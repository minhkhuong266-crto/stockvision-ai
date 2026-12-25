"""Bộ máy phân tích: chạy toàn bộ mô-đun theo thứ tự top-down và lưu kết quả vào MarketStore."""
from __future__ import annotations

import logging
import time
from datetime import date

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import RatingHistory, Signal, Setting, NewsItem
from ..analysis import features as F
from ..analysis import sectors as S
from ..analysis import market as M
from ..analysis import rating as R
from ..analysis import radar as RD
from ..analysis import signals as SG
from ..analysis.forecast import run_forecast
from ..analysis.indicators import support_resistance
from .store import store

log = logging.getLogger("stockvision.engine")


def get_weights(db: Session) -> dict:
    row = db.get(Setting, "weights")
    default = {"market_health": M.DEFAULT_WEIGHTS, "rating": R.MAX_POINTS}
    if row is None:
        db.add(Setting(key="weights", value=default))
        db.commit()
        return default
    return {**default, **row.value}


def recompute_all(db: Session, scan_signals: bool = True) -> dict:
    t0 = time.time()
    store.load_from_db(db)
    store.invalidate()
    weights = get_weights(db)
    # 1) Đặc trưng cơ sở
    ft = F.build_feature_table(store)
    # 2) Ngành
    sec = S.compute_sector_table(store, ft)
    sector_scores = sec["score"].to_dict()
    sector_phase = sec["phase"].to_dict()
    rrg = S.rrg(store)
    quad = {it["sector"]: it["quadrant"] for it in rrg["items"]}
    ft["sector_score"] = ft["sector"].map(sector_scores).fillna(50)
    ft["sector_phase"] = ft["sector"].map(sector_phase).fillna("")
    ft["sector_quadrant"] = ft["sector"].map(quad).fillna("")
    # 3) Chấm điểm cổ phiếu
    ratings = {}
    rows_hist = []
    today = store.as_of
    prev_scores = {r.ticker: r.score for r in db.scalars(select(RatingHistory).where(RatingHistory.date < today).order_by(RatingHistory.date)).all()}
    for t, row in ft.iterrows():
        rt = R.rate(row, float(row["sector_score"]), weights.get("rating"))
        rt["prev_score"] = prev_scores.get(t)
        rt["delta"] = round(rt["score"] - prev_scores[t], 1) if t in prev_scores else None
        ratings[t] = rt
        rows_hist.append((t, rt))
    ft["ai_score"] = pd.Series({t: r["score"] for t, r in ratings.items()})
    ft["grade"] = pd.Series({t: r["grade"] for t, r in ratings.items()})
    ft["quality_points"] = pd.Series({t: r["components"][0]["points"] for t, r in ratings.items()})
    ft["safety"] = pd.Series({t: r["components"][7]["points"] for t, r in ratings.items()})
    # lưu lịch sử điểm (một dòng / ngày)
    existing = {(r.ticker, r.date) for r in db.scalars(select(RatingHistory).where(RatingHistory.date == today)).all()}
    for t, rt in rows_hist:
        if (t, today) not in existing:
            db.add(RatingHistory(ticker=t, date=today, score=rt["score"], grade=rt["grade"], components={c["key"]: c["points"] for c in rt["components"]}))
    db.commit()
    # 4) Radar, Smart Money, bẫy giá, S/R
    radar, smart, traps, sr_map = {}, {}, {}, {}
    for t, row in ft.iterrows():
        df = store.df(t)
        radar[t] = RD.radar_score(df, row, float(row["sector_score"]), float(row["quality_points"]))
        smart[t] = RD.smart_money(df)
        traps[t] = RD.detect_traps(store, t)
        sr_map[t] = support_resistance(df)
    ft["radar_score"] = pd.Series({t: r["score"] for t, r in radar.items()})
    ft["radar_label"] = pd.Series({t: r["label"] for t, r in radar.items()})
    ft["smart_money_score"] = pd.Series({t: r["score"] for t, r in smart.items()})
    ft["smart_money_state"] = pd.Series({t: r["state"] for t, r in smart.items()})
    ft["trap_count"] = pd.Series({t: len(v) for t, v in traps.items()})
    ft["dist_to_resistance"] = pd.Series({t: r["dist_to_resistance_pct"] for t, r in radar.items()})
    ft["dist_to_hi20"] = pd.Series({t: round((store.df(t)["close"].iloc[-1] / store.df(t)["hi20"].iloc[-2] - 1) * 100, 2) for t in ft.index})
    ft["prop_net_5d"] = 0.0  # chưa có nguồn dữ liệu tự doanh -> 0, ghi rõ ở meta
    ft["sector_rank"] = ft.groupby("sector")["ai_score"].rank(ascending=False, method="first").astype(int)
    # 5) Tín hiệu
    if scan_signals:
        SG.run_scan(db, store, sector_scores, sector_phase, ft)
    latest_sig = {}
    for sg in db.scalars(select(Signal).order_by(Signal.bar_date.desc())).all():
        if sg.ticker not in latest_sig:
            latest_sig[sg.ticker] = sg
    idx_dates = store.df("VNINDEX")["date"].tolist()
    pos = {d: i for i, d in enumerate(idx_dates)}
    ft["signal_type"] = pd.Series({t: latest_sig[t].signal_type if t in latest_sig else "" for t in ft.index})
    ft["signal_age"] = pd.Series({t: (pos.get(today, 0) - pos.get(latest_sig[t].bar_date, 0)) if t in latest_sig else 999 for t in ft.index})
    ft["rr_ratio"] = pd.Series({t: (latest_sig[t].rr_ratio if t in latest_sig and latest_sig[t].status in ("open", "target1") else None) for t in ft.index})
    # 6) Thị trường
    br = M.breadth(store)
    br_prev = M.breadth(store, -2)
    health = M.compute_health(store, sec, weights.get("market_health"))
    cycle = M.detect_cycle(store, br)
    warnings = M.reversal_warnings(store, br, br_prev, sec)
    hist = M.health_history(store, sec, weights.get("market_health"), days=60)
    forecast = run_forecast(store.df("VNINDEX"))
    news_sec = {}
    for n in db.scalars(select(NewsItem).order_by(NewsItem.published_at.desc()).limit(60)).all():
        if n.sentiment == "positive":
            for s_ in n.sectors:
                news_sec[s_] = news_sec.get(s_, 0) + 1
    waves = S.wave_candidates(store, sec, ft, news_sec)
    # 7) Lưu
    store.set_analysis("features", ft)
    store.set_analysis("sectors", sec)
    store.set_analysis("rrg", rrg)
    store.set_analysis("ratings", ratings)
    store.set_analysis("radar", radar)
    store.set_analysis("smart", smart)
    store.set_analysis("traps", traps)
    store.set_analysis("sr", sr_map)
    store.set_analysis("health", health)
    store.set_analysis("health_history", hist)
    store.set_analysis("cycle", cycle)
    store.set_analysis("reversal", warnings)
    store.set_analysis("forecast", forecast)
    store.set_analysis("waves", waves)
    store.set_analysis("computed_at", time.time())
    dt = time.time() - t0
    log.info("Tính toán xong trong %.1fs", dt)
    return {"seconds": round(dt, 1), "stocks": int(len(ft)), "sectors": int(len(sec)), "as_of": str(today)}


def features() -> pd.DataFrame:
    ft = store.get_analysis("features")
    if ft is None:
        raise RuntimeError("Chưa tính toán")
    return ft


def clean(obj):
    """Chuyển numpy/NaN sang kiểu JSON."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        return None if (np.isnan(obj) or np.isinf(obj)) else float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    if isinstance(obj, (date,)):
        return obj.isoformat()
    if isinstance(obj, pd.Series):
        return clean(obj.to_dict())
    if isinstance(obj, pd.DataFrame):
        return clean(obj.to_dict(orient="records"))
    return obj

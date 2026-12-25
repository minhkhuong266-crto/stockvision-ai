"""Cổ phiếu: danh sách, 7 tab phân tích (tổng quan, kỹ thuật, cơ bản, định giá, dòng tiền, tin tức, lịch sử tín hiệu), nến đa khung."""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Signal, NewsItem, RatingHistory, User, Watchlist
from ..security import get_current_user
from ..services.store import store
from ..analysis.indicators import support_resistance, fibonacci_levels, volume_profile, candlestick_patterns, supertrend
from ..analysis.radar import store_intraday
from ..analysis.valuation import full_valuation
from ..analysis.signals import SIGNAL_TYPES
from .common import wrap, need_ticker, analysis

router = APIRouter(prefix="/api/stocks", tags=["stocks"])

LIST_COLS = ["ticker", "name", "sector", "exchange", "close", "ref", "ceiling", "floor", "change", "change_pct", "volume", "value", "market_cap",
             "ai_score", "grade", "radar_score", "smart_money_score", "smart_money_state", "signal_type", "signal_age", "rs20", "pe", "pb", "roe", "vol_ratio",
             "foreign_net_5d", "sector_score", "above_ma20", "above_ma50", "rsi"]


@router.get("")
def list_stocks(q: str | None = None, sector: str | None = None, sort: str = "market_cap", desc: bool = True, limit: int = 200):
    ft: pd.DataFrame = analysis("features")
    df = ft
    if q:
        ql = q.upper()
        df = df[df["ticker"].str.contains(ql) | df["name"].str.upper().str.contains(ql)]
    if sector:
        df = df[df["sector"] == sector]
    if sort in df.columns:
        df = df.sort_values(sort, ascending=not desc)
    return wrap(df[LIST_COLS].head(limit).to_dict(orient="records"))


@router.get("/search")
def search(q: str):
    ql = q.upper()
    out = [{"ticker": i.ticker, "name": i.name, "sector": i.sector, "is_index": i.is_index} for i in store.state.instruments.values()
           if ql in i.ticker or ql in i.name.upper()]
    # Ưu tiên: mã trùng khớp > mã bắt đầu bằng từ khóa > mã chứa > tên chứa
    out.sort(key=lambda r: (r["ticker"] != ql, not r["ticker"].startswith(ql), ql not in r["ticker"], r["ticker"]))
    return wrap(out[:15])


def _resample(df: pd.DataFrame, rule: str) -> pd.DataFrame:
    d = df.set_index(pd.to_datetime(df["date"]))
    agg = d.resample(rule).agg({"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum", "value": "sum", "foreign_net": "sum"}).dropna(subset=["close"])
    agg["date"] = agg.index.date
    return agg.reset_index(drop=True)


@router.get("/{ticker}/candles")
def candles(ticker: str, tf: str = Query("1D", pattern="^(1m|5m|15m|30m|1h|4h|1D|1W|1M)$"), limit: int = 500):
    t = need_ticker(ticker)
    if tf in ("1m", "5m", "15m", "30m", "1h", "4h"):
        intra = store_intraday(store, t)
        if tf != "1m":
            mins = {"5m": "5min", "15m": "15min", "30m": "30min", "1h": "60min", "4h": "240min"}[tf]
            d = intra.set_index("time").resample(mins).agg({"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}).dropna(subset=["close"]).reset_index()
        else:
            d = intra
        rows = [{"time": int(pd.Timestamp(r.time).timestamp()), "open": float(r.open), "high": float(r.high), "low": float(r.low), "close": float(r.close), "volume": float(r.volume)} for r in d.itertuples()]
        return wrap({"ticker": t, "tf": tf, "candles": rows[-limit:], "indicators": {}, "session": str(store.as_of),
                     "note": "Dữ liệu trong phiên chỉ có cho phiên gần nhất (DEMO: mô phỏng từ nến ngày)."})
    df = store.df(t)
    if tf == "1W":
        base = _resample(store.raw(t), "W-FRI")
    elif tf == "1M":
        base = _resample(store.raw(t), "ME")
    else:
        base = df
    from ..analysis.indicators import enrich
    e = enrich(base) if tf != "1D" else df
    st, st_dir = supertrend(e)
    e = e.assign(supertrend=st, st_dir=st_dir)
    e = e.tail(limit)
    def col(c):
        return [None if (v is None or (isinstance(v, float) and np.isnan(v))) else round(float(v), 4) for v in e[c]]
    out = {"ticker": t, "tf": tf,
           "candles": [{"time": str(d), "open": float(o), "high": float(h), "low": float(l), "close": float(c), "volume": float(v)} for d, o, h, l, c, v in zip(e["date"], e["open"], e["high"], e["low"], e["close"], e["volume"])],
           "indicators": {k: col(k) for k in ("ma10", "ma20", "ma50", "ma100", "ma200", "ema20", "ema50", "rsi", "macd", "macd_signal", "macd_hist", "bb_up", "bb_mid", "bb_lo",
                                              "atr", "adx", "plus_di", "minus_di", "stoch_k", "stoch_d", "obv", "mfi", "cmf", "vwap20", "supertrend", "st_dir", "ichi_conv", "ichi_base", "ichi_a", "ichi_b")},
           "overlays": {"support_resistance": support_resistance(df), "fibonacci": fibonacci_levels(df), "volume_profile": volume_profile(df), "patterns": candlestick_patterns(df),
                        "zones": _zones(df)}}
    return wrap(out)


def _zones(df: pd.DataFrame) -> dict:
    """Vùng tích lũy / phân phối tiềm năng, điểm phá vỡ, khoảng trống giá gần nhất."""
    seg = df.tail(120).reset_index(drop=True)
    zones = []
    # tích lũy: cửa sổ 20 phiên có biên độ < 10%
    i = 0
    while i < len(seg) - 20:
        w = seg.iloc[i:i + 20]
        rng = (w["high"].max() - w["low"].min()) / w["close"].mean()
        if rng < 0.10:
            j = i + 20
            while j < len(seg) and (seg["high"].iloc[i:j + 1].max() - seg["low"].iloc[i:j + 1].min()) / w["close"].mean() < 0.12:
                j += 1
            kind = "tích lũy" if seg["volume"].iloc[i:j].mean() < seg["volume"].mean() else "phân phối tiềm năng"
            zones.append({"from": str(seg["date"].iloc[i]), "to": str(seg["date"].iloc[min(j, len(seg) - 1)]), "low": float(seg["low"].iloc[i:j].min()), "high": float(seg["high"].iloc[i:j].max()), "kind": kind})
            i = j
        else:
            i += 1
    breakouts = []
    for k in range(21, len(seg)):
        if seg["close"].iloc[k] > seg["high"].iloc[k - 20:k].max() and seg["volume"].iloc[k] > seg["volume"].iloc[k - 20:k].mean() * 1.5:
            breakouts.append({"date": str(seg["date"].iloc[k]), "price": float(seg["close"].iloc[k]), "type": "phá vỡ"})
        if seg["close"].iloc[k] < seg["low"].iloc[k - 20:k].min() and seg["volume"].iloc[k] > seg["volume"].iloc[k - 20:k].mean() * 1.5:
            breakouts.append({"date": str(seg["date"].iloc[k]), "price": float(seg["close"].iloc[k]), "type": "phá vỡ xuống"})
    gaps = []
    for k in range(1, len(seg)):
        if seg["low"].iloc[k] > seg["high"].iloc[k - 1] * 1.005:
            gaps.append({"date": str(seg["date"].iloc[k]), "from": float(seg["high"].iloc[k - 1]), "to": float(seg["low"].iloc[k]), "type": "gap tăng"})
        if seg["high"].iloc[k] < seg["low"].iloc[k - 1] * 0.995:
            gaps.append({"date": str(seg["date"].iloc[k]), "from": float(seg["high"].iloc[k]), "to": float(seg["low"].iloc[k - 1]), "type": "gap giảm"})
    # đường xu hướng: hồi quy qua các đáy 60 phiên
    s60 = seg.tail(60)
    x = np.arange(len(s60))
    lows = s60["low"].values
    coef = np.polyfit(x, lows, 1)
    trend = {"from_date": str(s60["date"].iloc[0]), "to_date": str(s60["date"].iloc[-1]), "from_price": float(coef[1]), "to_price": float(coef[0] * (len(s60) - 1) + coef[1]),
             "direction": "tăng" if coef[0] > 0 else "giảm"}
    return {"zones": zones[-4:], "breakouts": breakouts[-5:], "gaps": gaps[-4:], "trendline": trend}


@router.get("/{ticker}/overview")
def overview(ticker: str, db: Session = Depends(get_db)):
    t = need_ticker(ticker)
    ft = analysis("features")
    if t not in ft.index:
        raise HTTPException(404, "Chỉ số không có trang phân tích chi tiết")
    r = ft.loc[t].to_dict()
    df = store.df(t)
    last = df.iloc[-1]
    inst = store.instrument(t)
    rt = analysis("ratings")[t]
    sig = db.scalars(select(Signal).where(Signal.ticker == t).order_by(Signal.bar_date.desc()).limit(1)).first()
    hist = [{"date": str(h.date), "score": h.score, "grade": h.grade} for h in db.scalars(select(RatingHistory).where(RatingHistory.ticker == t).order_by(RatingHistory.date)).all()]
    trend = {"short": "Tăng" if r["above_ma20"] and last["ma20_slope"] > 0 else "Giảm" if not r["above_ma20"] else "Đi ngang",
             "mid": "Tăng" if r["above_ma50"] and last["ma50_slope"] > 0 else "Giảm" if not r["above_ma50"] else "Đi ngang",
             "long": "Tăng" if r["above_ma200"] else "Giảm"}
    risk = "Cao" if (r["atr_pct"] or 0) > 3.5 or r["trap_count"] > 0 else "Trung bình" if (r["atr_pct"] or 0) > 2 else "Thấp"
    return wrap({"instrument": {"ticker": t, "name": inst.name, "sector": inst.sector, "exchange": inst.exchange, "shares_outstanding": inst.shares_outstanding},
                 "quote": {k: r[k] for k in ("close", "ref", "ceiling", "floor", "change", "change_pct", "volume", "value", "market_cap", "val_ma20")},
                 "rating": rt, "rating_history": hist, "trend": trend, "sector_score": r["sector_score"], "sector_phase": r["sector_phase"],
                 "smart_money": analysis("smart")[t], "radar": analysis("radar")[t], "traps": analysis("traps")[t], "risk_level": risk,
                 "signal": _sig_out(sig) if sig else None, "features": r})


def _sig_out(s: Signal) -> dict:
    return {"id": s.id, "ticker": s.ticker, "signal_type": s.signal_type, "signal_name": SIGNAL_TYPES.get(s.signal_type, s.signal_type), "strategy": s.strategy,
            "strategy_name": (s.explanation or {}).get("strategy_name"), "bar_date": str(s.bar_date), "created_at": s.created_at.isoformat(), "price": s.price,
            "buy_zone": [s.buy_zone_low, s.buy_zone_high], "target1": s.target1, "target2": s.target2, "stop_loss": s.stop_loss, "rr_ratio": s.rr_ratio,
            "expected_return_pct": round((s.target1 / s.price - 1) * 100, 2) if s.target1 else None, "risk_pct": round((1 - s.stop_loss / s.price) * 100, 2) if s.stop_loss else None,
            "score": s.score, "horizon": s.horizon, "explanation": s.explanation, "algo_version": s.algo_version, "status": s.status, "closed_at": str(s.closed_at) if s.closed_at else None,
            "close_price": s.close_price, "result_pct": s.result_pct, "outcome": s.outcome, "history": s.history}


@router.get("/{ticker}/fundamentals")
def fundamentals(ticker: str):
    t = need_ticker(ticker)
    funds = store.fundamentals(t)
    ttm = store.ttm(t)
    inst = store.instrument(t)
    ft = analysis("features")
    peers = ft[(ft["sector"] == inst.sector)][["ticker", "name", "pe", "pb", "roe", "profit_growth", "net_margin", "market_cap", "ai_score", "dividend_yield"]].sort_values("market_cap", ascending=False)
    quarters = [{"period": f["period"], "published_at": str(f["published_at"]), **{k: v for k, v in f["data"].items() if k not in ("shareholders", "dividend_history")}} for f in funds]
    # so sánh cùng kỳ và trung bình 5 năm (theo dữ liệu có)
    yoy = []
    for i in range(4, len(funds)):
        a, b = funds[i]["data"], funds[i - 4]["data"]
        yoy.append({"period": funds[i]["period"], "revenue_yoy": (a["revenue"] / b["revenue"] - 1) if b.get("revenue") else None, "profit_yoy": (a["net_profit"] / b["net_profit"] - 1) if b.get("net_profit") else None})
    annual = {}
    for f in funds:
        y = f["period"][:4]
        annual.setdefault(y, {"revenue": 0, "net_profit": 0, "quarters": 0})
        annual[y]["revenue"] += f["data"].get("revenue") or 0
        annual[y]["net_profit"] += f["data"].get("net_profit") or 0
        annual[y]["quarters"] += 1
    kind = "bank" if ttm.get("nim") is not None or ttm.get("is_bank") else "securities" if inst.sector == "Chứng khoán" else "insurance" if inst.sector == "Bảo hiểm" else "general"
    return wrap({"ticker": t, "kind": kind, "ttm": {k: v for k, v in ttm.items() if k not in ("shareholders", "dividend_history")}, "quarters": quarters, "yoy": yoy,
                 "annual": [{"year": y, **v} for y, v in sorted(annual.items())], "shareholders": ttm.get("shareholders"), "dividend_history": ttm.get("dividend_history"),
                 "peers": peers.to_dict(orient="records"), "sector_median": {"pe": float(peers["pe"].median()) if peers["pe"].notna().any() else None, "pb": float(peers["pb"].median()) if peers["pb"].notna().any() else None, "roe": float(peers["roe"].median())}})


class ValuationIn(BaseModel):
    overrides: dict = {}


@router.get("/{ticker}/valuation")
def valuation(ticker: str):
    return _valuation(ticker, {})


@router.post("/{ticker}/valuation")
def valuation_custom(ticker: str, body: ValuationIn):
    return _valuation(ticker, body.overrides)


def _valuation(ticker: str, overrides: dict):
    t = need_ticker(ticker)
    inst = store.instrument(t)
    ft = analysis("features")
    peers = ft[(ft["sector"] == inst.sector) & (ft["ticker"] != t)]
    price = float(store.raw(t)["close"].iloc[-1])
    ttm = store.ttm(t)
    v = full_valuation(ttm, price, inst.shares_outstanding, peers["pe"].median() if len(peers) else None, peers["pb"].median() if len(peers) else None, peers, overrides)
    return wrap({"ticker": t, **v})


@router.get("/{ticker}/flow")
def flow(ticker: str, db: Session = Depends(get_db)):
    t = need_ticker(ticker)
    df = store.df(t).tail(60)
    rows = [{"date": str(r.date), "close": float(r.close), "volume": float(r.volume), "value": float(r.value), "foreign_net": float(r.foreign_net), "vol_ratio": None if np.isnan(r.vol_ratio) else round(float(r.vol_ratio), 2),
             "cmf": None if np.isnan(r.cmf) else round(float(r.cmf), 3), "mfi": None if np.isnan(r.mfi) else round(float(r.mfi), 1), "obv": float(r.obv),
             "abnormal": bool(r.vol_ratio > 2.0) if not np.isnan(r.vol_ratio) else False} for r in df.itertuples()]
    last = df.iloc[-1]
    pressure = float(((df["close"] - df["low"]) / (df["high"] - df["low"]).replace(0, np.nan)).tail(10).mean())
    news = db.scalars(select(NewsItem).where(NewsItem.category.in_(["co_dong_lon"])).order_by(NewsItem.published_at.desc()).limit(100)).all()
    insider = [{"date": n.published_at.isoformat(), "title": n.title, "source": n.source} for n in news if t in (n.tickers or [])][:10]
    return wrap({"ticker": t, "series": rows, "smart_money": analysis("smart")[t],
                 "published": {"foreign_net_5d": float(df["foreign_net"].tail(5).sum()), "foreign_net_20d": float(df["foreign_net"].tail(20).sum()), "proprietary": None,
                               "insider_and_major_holders": insider, "note": "Khối ngoại: dữ liệu công bố (DEMO mô phỏng). Tự doanh: chưa có nguồn. Cổ đông lớn/nội bộ: từ tin công bố."},
                 "inferred": {"buy_pressure_10d": round(pressure, 3), "state": analysis("smart")[t]["state"], "note": "Suy luận từ giá và khối lượng, không phải dữ liệu công bố."}})


@router.get("/{ticker}/news")
def news(ticker: str, db: Session = Depends(get_db)):
    t = need_ticker(ticker)
    items = db.scalars(select(NewsItem).order_by(NewsItem.published_at.desc()).limit(500)).all()
    inst = store.instrument(t)
    rel = [n for n in items if t in (n.tickers or []) or (not n.tickers and inst.sector in (n.sectors or []))][:40]
    return wrap([{"id": n.id, "title": n.title, "summary": n.summary, "source": n.source, "url": n.url, "published_at": n.published_at.isoformat(), "tickers": n.tickers,
                  "sectors": n.sectors, "sentiment": n.sentiment, "impact": n.impact, "category": n.category, "analysis": n.analysis, "is_demo": n.is_demo} for n in rel])


@router.get("/{ticker}/signals")
def signals(ticker: str, db: Session = Depends(get_db)):
    t = need_ticker(ticker)
    rows = db.scalars(select(Signal).where(Signal.ticker == t).order_by(Signal.bar_date.desc())).all()
    return wrap([_sig_out(s) for s in rows])


# ---- watchlist
class WatchIn(BaseModel):
    ticker: str
    note: str = ""


@router.get("/watchlist/mine")
def my_watchlist(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ft = analysis("features")
    rows = db.scalars(select(Watchlist).where(Watchlist.user_id == user.id)).all()
    out = []
    for w in rows:
        if w.ticker in ft.index:
            out.append({**ft.loc[w.ticker][LIST_COLS].to_dict(), "note": w.note})
    return wrap(out)


@router.post("/watchlist")
def add_watch(body: WatchIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    t = need_ticker(body.ticker)
    if not db.scalar(select(Watchlist).where(Watchlist.user_id == user.id, Watchlist.ticker == t)):
        db.add(Watchlist(user_id=user.id, ticker=t, note=body.note))
        db.commit()
    return {"ok": True}


@router.delete("/watchlist/{ticker}")
def del_watch(ticker: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    w = db.scalar(select(Watchlist).where(Watchlist.user_id == user.id, Watchlist.ticker == ticker.upper()))
    if w:
        db.delete(w)
        db.commit()
    return {"ok": True}

"""Signal AI: quét toàn bộ cổ phiếu, phát sinh tín hiệu theo 11 loại, lưu DB với mã định danh + phiên bản thuật toán,
theo dõi kết quả (đúng/sai/hết hiệu lực) để công khai hiệu suất.
"""
from __future__ import annotations

import re
from datetime import date, datetime

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Signal
from ..services.store import MarketStore
from .strategies import Arr, evaluate_all

SIGNAL_TYPES = {
    "theo_doi": "Theo dõi", "chuan_bi_mua": "Chuẩn bị mua", "mua_tham_do": "Mua thăm dò", "mua_xac_nhan": "Mua xác nhận",
    "mua_gia_tang": "Mua gia tăng", "nam_giu": "Nắm giữ", "canh_bao_rui_ro": "Cảnh báo rủi ro", "chot_loi_mot_phan": "Chốt lời một phần",
    "chot_loi": "Chốt lời", "cat_lo": "Cắt lỗ", "dung_ngoai": "Đứng ngoài",
}
SIGNAL_MEANING = {
    "theo_doi": "Bắt đầu có dấu hiệu tích cực", "chuan_bi_mua": "Gần đạt điều kiện kích hoạt", "mua_tham_do": "Đạt điều kiện chiến lược thăm dò",
    "mua_xac_nhan": "Xu hướng được xác nhận", "mua_gia_tang": "Vị thế và xu hướng đáp ứng điều kiện", "nam_giu": "Chiến lược vẫn còn hiệu lực",
    "canh_bao_rui_ro": "Xuất hiện dấu hiệu suy yếu", "chot_loi_mot_phan": "Đạt mục tiêu trung gian", "chot_loi": "Đạt mục tiêu chiến lược",
    "cat_lo": "Vi phạm ngưỡng rủi ro", "dung_ngoai": "Điều kiện giao dịch không phù hợp",
}
PROBING = {"pullback", "mean_reversion", "wyckoff", "value", "dividend", "growth"}


def _horizon_max(h: str) -> int:
    m = re.findall(r"\d+", h or "")
    return int(m[-1]) if m else 20


def market_ok_series(store: MarketStore) -> np.ndarray:
    idx = store.df("VNINDEX")
    ok = (idx["close"] > idx["ma50"]) | ((idx["close"] > idx["ma20"]) & (idx["ma20_slope"] > 0))
    return ok.fillna(True).values


def scan_bar(a: Arr, i: int, fund: dict, ctx: dict) -> list[dict]:
    """Tín hiệu tại phiên i cho một cổ phiếu (chưa lưu DB)."""
    out = []
    cands = evaluate_all(a, i, fund, ctx)
    cands.sort(key=lambda r: -r["strength"])
    if cands:
        best = cands[0]
        stype = "mua_tham_do" if best["strategy"] in PROBING else "mua_xac_nhan"
        warn = []
        if not ctx.get("market_ok", True):
            warn.append("Thị trường chung đang xấu (VN-Index dưới MA50): hạ cấp tín hiệu xuống Theo dõi, chỉ giải ngân tỷ trọng nhỏ nếu có.")
            stype = "theo_doi"
        if ctx.get("sector_score", 50) < 40:
            warn.append(f"Sức mạnh ngành yếu ({ctx.get('sector_score', 0):.0f}/100).")
        entry = float(a.close[i])
        stop = float(best["stop"])
        rr = (best["target1"] - entry) / (entry - stop) if entry > stop else None
        out.append({"signal_type": stype, "strategy": best["strategy"], "strategy_name": best["strategy_name"], "price": entry,
                    "buy_zone_low": float(best["entry_low"]), "buy_zone_high": float(best["entry_high"]), "target1": float(best["target1"]),
                    "target2": float(best["target2"]), "stop_loss": stop, "rr_ratio": round(rr, 2) if rr else None, "horizon": best["horizon"],
                    "reasons": best["reasons"], "warnings": warn,
                    "other_strategies": [c["strategy_name"] for c in cands[1:4]],
                    "invalidate": f"Tín hiệu mất hiệu lực nếu giá đóng cửa dưới {stop:,.0f} đồng."})
    # Chuẩn bị mua: sát đỉnh 20 phiên, KL tăng, nền chặt, chưa vượt
    if not cands and i > 60 and not np.isnan(a.hi20[i - 1]) and a.hi20[i - 1] * 0.97 <= a.close[i] < a.hi20[i - 1] and a.vol_ratio[i] > 1.1 and a.close[i] > a.ma50[i] and a.range20[i] < 0.14:
        out.append({"signal_type": "chuan_bi_mua", "strategy": "breakout", "strategy_name": "Breakout – Vượt nền", "price": float(a.close[i]),
                    "buy_zone_low": float(a.hi20[i - 1]), "buy_zone_high": float(a.hi20[i - 1] * 1.015), "target1": None, "target2": None,
                    "stop_loss": float(a.lo20[i]), "rr_ratio": None, "horizon": "1–5 phiên",
                    "reasons": [f"Giá cách đỉnh 20 phiên {a.hi20[i - 1]:,.0f} chưa tới 3%", "Khối lượng bắt đầu tăng", "Nền giá chặt"],
                    "warnings": [], "other_strategies": [], "invalidate": "Mất hiệu lực nếu giá rơi dưới đáy 20 phiên."})
    # Cảnh báo rủi ro: thủng MA20 lần đầu trong xu hướng tăng / dòng tiền âm mạnh / quá mua kéo dài
    if i > 60 and not np.isnan(a.ma20[i]):
        broke = a.close[i] < a.ma20[i] <= a.close[i - 1] and a.ma20[i] > a.ma50[i]
        flow_neg = a.cmf[i] < -0.12 and a.close[i] < a.close[i - 5]
        overext = a.rsi[i] > 80 and a.close[i] / a.ma20[i] > 1.18
        if broke or flow_neg or overext:
            rs = []
            if broke:
                rs.append("Giá đóng cửa thủng MA20 lần đầu trong xu hướng tăng")
            if flow_neg:
                rs.append(f"CMF {a.cmf[i]:.2f}: dòng tiền rút ra mạnh")
            if overext:
                rs.append(f"RSI {a.rsi[i]:.0f}, giá cao hơn MA20 {(a.close[i] / a.ma20[i] - 1) * 100:.0f}%: quá nóng")
            out.append({"signal_type": "canh_bao_rui_ro", "strategy": "risk", "strategy_name": "Quản trị rủi ro", "price": float(a.close[i]),
                        "buy_zone_low": None, "buy_zone_high": None, "target1": None, "target2": None, "stop_loss": None, "rr_ratio": None,
                        "horizon": "1–5 phiên", "reasons": rs, "warnings": [], "other_strategies": [],
                        "invalidate": "Hết cảnh báo khi giá lấy lại MA20 với khối lượng tăng."})
    return out


def _sid(ticker: str, d: date, stype: str, strategy: str) -> str:
    return f"SV-{d:%Y%m%d}-{ticker}-{stype}-{strategy}"[:40]


def run_scan(db: Session, store: MarketStore, sector_scores: dict[str, float], sector_phase: dict[str, str], features: pd.DataFrame,
             lookback_days: int = 250) -> dict:
    """Quét lịch sử `lookback_days` phiên (lần đầu) hoặc chỉ các phiên mới, lưu tín hiệu mới và cập nhật trạng thái."""
    s = get_settings()
    idx = store.df("VNINDEX")
    mok = market_ok_series(store)
    existing_ids = set(db.scalars(select(Signal.id)).all())
    last_scanned = db.scalar(select(Signal.bar_date).order_by(Signal.bar_date.desc()).limit(1))
    dates = list(idx["date"].values)
    n = len(dates)
    start_i = max(60, n - lookback_days)
    if last_scanned is not None:
        try:
            start_i = max(start_i, dates.index(last_scanned))
        except ValueError:
            pass
    # Tín hiệu mua đang mở theo mã (để tránh phát trùng)
    open_by_ticker: dict[str, date] = {}
    for sg in db.scalars(select(Signal).where(Signal.status.in_(["open", "target1"]))).all():
        open_by_ticker[sg.ticker] = sg.bar_date
    pe_med = features.groupby("sector")["pe"].median().to_dict() if len(features) else {}
    created = 0
    now = datetime.utcnow()
    for inst in store.stocks():
        df = store.df(inst.ticker)
        if df is None or len(df) < 80:
            continue
        a = Arr(df)
        fund = store.latest_fund(inst.ticker)
        frow = features.loc[inst.ticker] if inst.ticker in features.index else {}
        date_pos = {d: k for k, d in enumerate(df["date"].values)}
        last_warn_i = -99
        for i in range(start_i, n):
            d = dates[i]
            k = date_pos.get(d)
            if k is None or k < 60:
                continue
            ctx = {"market_ok": bool(mok[i]), "idx_ret20": float(idx["ret20"].iloc[i]) if not np.isnan(idx["ret20"].iloc[i]) else 0,
                   "idx_ret60": float(idx["ret60"].iloc[i]) if not np.isnan(idx["ret60"].iloc[i]) else 0,
                   "sector": inst.sector, "sector_score": sector_scores.get(inst.sector, 50), "sector_phase": sector_phase.get(inst.sector, ""),
                   "pe": frow.get("pe") if isinstance(frow, pd.Series) else None, "pb": frow.get("pb") if isinstance(frow, pd.Series) else None,
                   "pe_sector_median": pe_med.get(inst.sector)}
            for sg in scan_bar(a, k, fund, ctx):
                st = sg["signal_type"]
                if st in ("mua_tham_do", "mua_xac_nhan", "theo_doi", "chuan_bi_mua"):
                    od = open_by_ticker.get(inst.ticker)
                    if od is not None and (d - od).days < 25:
                        continue
                if st == "canh_bao_rui_ro":
                    # Chỉ ghi nhận khi mã đang/vừa có tín hiệu mua (trong 30 phiên) hoặc thủng MA20 trong xu hướng tăng, tối đa 1 lần/5 phiên
                    od = open_by_ticker.get(inst.ticker)
                    relevant = (od is not None and 0 <= (d - od).days <= 45) or any("thủng MA20" in x for x in sg["reasons"])
                    if not relevant or k - last_warn_i < 5:
                        continue
                    last_warn_i = k
                sid = _sid(inst.ticker, d, st, sg["strategy"])
                if sid in existing_ids:
                    continue
                is_buy = st in ("mua_tham_do", "mua_xac_nhan")
                row = Signal(id=sid, ticker=inst.ticker, signal_type=st, strategy=sg["strategy"], created_at=now, bar_date=d, price=sg["price"],
                             buy_zone_low=sg["buy_zone_low"], buy_zone_high=sg["buy_zone_high"], target1=sg["target1"], target2=sg["target2"],
                             stop_loss=sg["stop_loss"], rr_ratio=sg["rr_ratio"], horizon=sg["horizon"], algo_version=s.algo_version,
                             score=float(frow.get("ai_score")) if isinstance(frow, pd.Series) and frow.get("ai_score") is not None else None,
                             explanation={"strategy_name": sg["strategy_name"], "reasons": sg["reasons"], "warnings": sg["warnings"],
                                          "other_strategies": sg["other_strategies"], "invalidate": sg["invalidate"], "market_ok": ctx["market_ok"],
                                          "sector_score": ctx["sector_score"]},
                             status="open" if is_buy else "closed", closed_at=None if is_buy else d,
                             history=[{"date": str(d), "event": "created", "version": s.algo_version}])
                db.add(row)
                existing_ids.add(sid)
                created += 1
                if is_buy:
                    open_by_ticker[inst.ticker] = d
        db.flush()
    db.commit()
    updated = track_open_signals(db, store)
    return {"created": created, "updated": updated, "scanned_from": str(dates[start_i]), "scanned_to": str(dates[-1])}


def track_open_signals(db: Session, store: MarketStore) -> int:
    """Cập nhật trạng thái các tín hiệu mua đang mở: chạm mục tiêu, cắt lỗ, hết hạn, nắm giữ, mua gia tăng."""
    updated = 0
    for sg in db.scalars(select(Signal).where(Signal.status.in_(["open", "target1"]))).all():
        df = store.df(sg.ticker)
        if df is None:
            continue
        after = df[df["date"] > sg.bar_date]
        if after.empty:
            continue
        max_sessions = _horizon_max(sg.horizon)
        stop = sg.stop_loss if sg.status == "open" else sg.price  # sau mục tiêu 1 dời dừng lỗ về hòa vốn
        hist = list(sg.history or [])
        changed = False
        for pos, (_, r) in enumerate(after.iterrows(), start=1):
            d = r["date"]
            if sg.stop_loss is not None and r["low"] <= stop:
                px = min(r["open"], stop) if r["open"] < stop else stop
                sg.status, sg.closed_at, sg.close_price = "stopped", d, float(px)
                sg.result_pct = round((px / sg.price - 1) * 100, 2)
                sg.outcome = "neutral" if len([h for h in hist if h["event"] == "chot_loi_mot_phan"]) else "wrong"
                hist.append({"date": str(d), "event": "cat_lo", "price": float(px)})
                changed = True
                break
            if sg.target2 and r["high"] >= sg.target2:
                sg.status, sg.closed_at, sg.close_price = "target2", d, float(sg.target2)
                sg.result_pct = round((sg.target2 / sg.price - 1) * 100, 2)
                sg.outcome = "correct"
                hist.append({"date": str(d), "event": "chot_loi", "price": float(sg.target2)})
                changed = True
                break
            if sg.target1 and sg.status == "open" and r["high"] >= sg.target1:
                sg.status = "target1"
                sg.outcome = "correct"
                stop = sg.price
                hist.append({"date": str(d), "event": "chot_loi_mot_phan", "price": float(sg.target1), "note": "Dời dừng lỗ về giá vào"})
                changed = True
                continue
            if pos >= max_sessions:
                sg.status, sg.closed_at, sg.close_price = "expired", d, float(r["close"])
                sg.result_pct = round((r["close"] / sg.price - 1) * 100, 2)
                sg.outcome = "correct" if sg.result_pct > 0 else "wrong"
                hist.append({"date": str(d), "event": "het_hieu_luc", "price": float(r["close"])})
                changed = True
                break
            # Mua gia tăng: vượt đỉnh 20 phiên với KL tăng, lãi > 3%, chưa đạt mục tiêu 1
            if sg.status == "open" and r["close"] > r["hi20"] * 0.999 and r["vol_ratio"] > 1.2 and r["close"] > sg.price * 1.03 \
                    and not any(h["event"] == "mua_gia_tang" for h in hist):
                hist.append({"date": str(d), "event": "mua_gia_tang", "price": float(r["close"])})
                changed = True
        if sg.status in ("open", "target1"):
            last = after.iloc[-1]
            cur = round((last["close"] / sg.price - 1) * 100, 2)
            state = "nam_giu" if last["close"] > last["ma20"] else "canh_bao_rui_ro"
            if not hist or hist[-1].get("event") not in (state,) or hist[-1].get("date") != str(last["date"]):
                if not hist or hist[-1].get("event") != state:
                    hist.append({"date": str(last["date"]), "event": state, "price": float(last["close"]), "pnl_pct": cur})
                    changed = True
        if changed:
            sg.history = hist
            updated += 1
    db.commit()
    return updated


def performance_report(db: Session) -> dict:
    rows = db.scalars(select(Signal).where(Signal.signal_type.in_(["mua_tham_do", "mua_xac_nhan"]))).all()
    closed = [r for r in rows if r.status in ("target2", "stopped", "expired") and r.result_pct is not None]
    def stats(items):
        if not items:
            return {"n": 0}
        res = np.array([x.result_pct for x in items])
        wins = res[res > 0]
        losses = res[res <= 0]
        pf = (wins.sum() / abs(losses.sum())) if len(losses) and losses.sum() != 0 else None
        return {"n": len(items), "win_rate": round(float((res > 0).mean()) * 100, 1), "avg_return": round(float(res.mean()), 2),
                "avg_win": round(float(wins.mean()), 2) if len(wins) else 0, "avg_loss": round(float(losses.mean()), 2) if len(losses) else 0,
                "profit_factor": round(float(pf), 2) if pf else None, "expectancy": round(float(res.mean()), 2),
                "best": round(float(res.max()), 2), "worst": round(float(res.min()), 2)}
    by_strategy = {}
    for r in closed:
        by_strategy.setdefault(r.strategy, []).append(r)
    by_month = {}
    for r in closed:
        by_month.setdefault(r.bar_date.strftime("%Y-%m"), []).append(r)
    open_n = sum(1 for r in rows if r.status in ("open", "target1"))
    return {"overall": stats(closed), "open": open_n, "total": len(rows),
            "by_strategy": {k: stats(v) for k, v in sorted(by_strategy.items())},
            "by_month": [{"month": k, **stats(v)} for k, v in sorted(by_month.items())],
            "by_status": {st: sum(1 for r in rows if r.status == st) for st in ("open", "target1", "target2", "stopped", "expired")},
            "note": "Kết quả tính theo giá mục tiêu/dừng lỗ lý thuyết, chưa gồm phí, thuế, trượt giá; là kết quả mô phỏng trên dữ liệu lịch sử, không phải giao dịch thật."}

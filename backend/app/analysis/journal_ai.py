"""AI phân tích nhật ký giao dịch: phát hiện mua đuổi, bán hoảng loạn, không tuân thủ cắt lỗ, chốt sớm, giao dịch quá nhiều,
tập trung vốn, thay đổi chiến lược thiếu nhất quán; báo cáo kỷ luật tuần/tháng."""
from __future__ import annotations

from collections import Counter
from datetime import date, timedelta

import numpy as np

from ..services.store import MarketStore


def analyze_entries(entries: list, store: MarketStore, total_equity: float | None = None) -> dict:
    findings = []
    buys = [e for e in entries if e.side == "buy"]
    sells = [e for e in entries if e.side == "sell"]
    chase = []
    for e in buys:
        df = store.raw(e.ticker)
        if df is None:
            continue
        before = df[df["date"] <= e.trade_date].tail(4)
        if len(before) >= 4 and before["close"].iloc[-1] / before["close"].iloc[0] - 1 > 0.06:
            chase.append(e.ticker)
    if chase:
        findings.append({"type": "mua_duoi", "title": "Mua đuổi", "count": len(chase), "detail": f"Mua sau khi giá đã tăng hơn 6% trong 3 phiên: {', '.join(sorted(set(chase)))}."})
    panic = []
    for e in sells:
        df = store.raw(e.ticker)
        if df is None:
            continue
        before = df[df["date"] <= e.trade_date].tail(3)
        if len(before) >= 3 and before["close"].iloc[-1] / before["close"].iloc[0] - 1 < -0.05 and (e.emotion_before or "").lower() in ("sợ", "hoảng", "lo lắng", "panic", "fear"):
            panic.append(e.ticker)
    if panic:
        findings.append({"type": "ban_hoang_loan", "title": "Bán hoảng loạn", "count": len(panic), "detail": f"Bán khi giá giảm hơn 5% trong 2 phiên với tâm lý lo sợ: {', '.join(sorted(set(panic)))}."})
    # Không tuân thủ cắt lỗ: có planned_stop ở lệnh mua, kết quả bán lỗ sâu hơn kế hoạch >3 điểm %
    no_stop = []
    for b in buys:
        if not b.planned_stop:
            continue
        plan_loss = (b.planned_stop / b.price - 1) * 100
        for s in sells:
            if s.ticker == b.ticker and s.trade_date >= b.trade_date:
                real = (s.price / b.price - 1) * 100
                if real < plan_loss - 3:
                    no_stop.append(f"{b.ticker} (kế hoạch {plan_loss:.1f}%, thực tế {real:.1f}%)")
                break
    if no_stop:
        findings.append({"type": "khong_cat_lo", "title": "Không tuân thủ cắt lỗ", "count": len(no_stop), "detail": "; ".join(no_stop)})
    early = []
    for b in buys:
        if not b.planned_target:
            continue
        for s in sells:
            if s.ticker == b.ticker and s.trade_date >= b.trade_date:
                if s.price > b.price and s.price < b.price + (b.planned_target - b.price) * 0.5:
                    early.append(f"{b.ticker} (chốt tại {s.price:,.0f}, mục tiêu {b.planned_target:,.0f})")
                break
    if early:
        findings.append({"type": "chot_som", "title": "Chốt lời quá sớm so với kế hoạch", "count": len(early), "detail": "; ".join(early)})
    # Giao dịch quá nhiều: > 12 lệnh / 20 ngày
    if entries:
        last = max(e.trade_date for e in entries)
        recent = [e for e in entries if e.trade_date >= last - timedelta(days=28)]
        if len(recent) > 12:
            findings.append({"type": "giao_dich_qua_nhieu", "title": "Giao dịch quá nhiều", "count": len(recent), "detail": f"{len(recent)} lệnh trong 4 tuần gần nhất."})
    # Tập trung vốn
    if total_equity:
        big = [e for e in buys if e.price * e.quantity > total_equity * 0.3]
        if big:
            findings.append({"type": "tap_trung_von", "title": "Tập trung vốn quá mức", "count": len(big), "detail": f"Lệnh mua lớn hơn 30% tài sản: {', '.join(sorted({e.ticker for e in big}))}."})
    # Thiếu nhất quán chiến lược
    strat = [e.strategy for e in entries if e.strategy]
    if len(strat) >= 6 and len(set(strat)) >= 4 and Counter(strat).most_common(1)[0][1] / len(strat) < 0.4:
        findings.append({"type": "thieu_nhat_quan", "title": "Thay đổi chiến lược thiếu nhất quán", "count": len(set(strat)), "detail": f"Dùng {len(set(strat))} chiến lược khác nhau trong {len(strat)} lệnh."})
    # Điểm kỷ luật
    score = 100 - sum(min(20, f["count"] * 5) for f in findings)
    outcomes = [e.outcome_pct for e in entries if e.outcome_pct is not None]
    stats = {"entries": len(entries), "with_plan": sum(1 for e in entries if e.plan), "avg_outcome_pct": round(float(np.mean(outcomes)), 2) if outcomes else None,
             "win_rate_pct": round(float(np.mean([o > 0 for o in outcomes]) * 100), 1) if outcomes else None,
             "emotions": dict(Counter((e.emotion_before or "").lower() for e in entries if e.emotion_before))}
    return {"discipline_score": max(0, score), "findings": findings, "stats": stats}


def periodic_report(entries: list, store: MarketStore, period: str = "week") -> dict:
    if not entries:
        return {"period": period, "message": "Chưa có nhật ký giao dịch."}
    last = max(e.trade_date for e in entries)
    days = 7 if period == "week" else 30
    cur = [e for e in entries if e.trade_date > last - timedelta(days=days)]
    prev = [e for e in entries if last - timedelta(days=2 * days) < e.trade_date <= last - timedelta(days=days)]
    a_cur = analyze_entries(cur, store)
    a_prev = analyze_entries(prev, store)
    return {"period": period, "from": str(last - timedelta(days=days)), "to": str(last), "current": a_cur, "previous": a_prev,
            "delta_discipline": a_cur["discipline_score"] - a_prev["discipline_score"],
            "advice": [f"Khắc phục: {f['title'].lower()}" for f in a_cur["findings"]] or ["Duy trì kỷ luật hiện tại."]}

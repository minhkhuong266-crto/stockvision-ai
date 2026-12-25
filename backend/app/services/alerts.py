"""Cảnh báo thông minh: đánh giá quy tắc, chống trùng, giới hạn tần suất, khung giờ im lặng, ưu tiên; gửi in-app và Telegram (nếu cấu hình)."""
from __future__ import annotations

import logging
from datetime import datetime, time, timedelta

import httpx
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AlertRule, AlertEvent, Signal, SavedScreen, Portfolio
from .store import store
from ..analysis.screener import evaluate

log = logging.getLogger("stockvision.alerts")

KINDS = {
    "price_above": "Giá vượt ngưỡng", "price_below": "Giá giảm dưới ngưỡng", "volume_spike": "Khối lượng đột biến", "signal": "Xuất hiện tín hiệu mua/bán",
    "stop_hit": "Vi phạm ngưỡng cắt lỗ", "target_hit": "Đạt mục tiêu lợi nhuận", "ai_score_change": "Điểm AI thay đổi mạnh", "sector_flow": "Dòng tiền ngành đảo chiều",
    "market_distribution": "Thị trường có dấu hiệu phân phối", "news": "Tin tức quan trọng", "screen": "Cổ phiếu mới đáp ứng bộ lọc", "portfolio_risk": "Danh mục vượt giới hạn rủi ro",
}


def _in_quiet(rule: AlertRule, now: datetime) -> bool:
    if not rule.quiet_from or not rule.quiet_to:
        return False
    f = time.fromisoformat(rule.quiet_from)
    t = time.fromisoformat(rule.quiet_to)
    n = now.time()
    return (f <= n <= t) if f <= t else (n >= f or n <= t)


def _evaluate_rule(db: Session, rule: AlertRule, ft: pd.DataFrame) -> list[tuple[str, str, str]]:
    """Trả về danh sách (dedupe_key, title, body)."""
    out = []
    p = rule.params or {}
    as_of = str(store.as_of)
    if rule.kind in ("price_above", "price_below", "volume_spike", "ai_score_change") and rule.ticker and rule.ticker in ft.index:
        r = ft.loc[rule.ticker]
        if rule.kind == "price_above" and r["close"] >= float(p.get("price", 0)):
            out.append((f"{rule.id}:{as_of}", f"{rule.ticker} vượt {p.get('price'):,.0f}", f"Giá hiện tại {r['close']:,.0f} ({r['change_pct']:+.2f}%)."))
        if rule.kind == "price_below" and r["close"] <= float(p.get("price", 0)):
            out.append((f"{rule.id}:{as_of}", f"{rule.ticker} giảm dưới {p.get('price'):,.0f}", f"Giá hiện tại {r['close']:,.0f} ({r['change_pct']:+.2f}%)."))
        if rule.kind == "volume_spike" and r["vol_ratio"] >= float(p.get("ratio", 2.0)):
            out.append((f"{rule.id}:{as_of}", f"{rule.ticker} khối lượng đột biến {r['vol_ratio']:.1f}x", f"Khối lượng {r['volume']:,.0f}, gấp {r['vol_ratio']:.1f} lần trung bình 20 phiên."))
        if rule.kind == "ai_score_change":
            rt = store.get_analysis("ratings", {}).get(rule.ticker, {})
            if rt.get("delta") is not None and abs(rt["delta"]) >= float(p.get("delta", 8)):
                out.append((f"{rule.id}:{as_of}", f"Điểm AI {rule.ticker} thay đổi {rt['delta']:+.1f}", f"Điểm hiện tại {rt['score']} ({rt['grade']})."))
    if rule.kind in ("signal", "stop_hit", "target_hit"):
        since = store.as_of - timedelta(days=3)
        q = select(Signal).where(Signal.bar_date >= since)
        if rule.ticker:
            q = q.where(Signal.ticker == rule.ticker)
        for sg in db.scalars(q).all():
            if rule.kind == "signal" and sg.signal_type in ("mua_tham_do", "mua_xac_nhan", "canh_bao_rui_ro") and sg.bar_date == store.as_of:
                out.append((f"sig:{sg.id}", f"{sg.ticker}: {sg.explanation.get('strategy_name', sg.strategy)} – {sg.signal_type}", f"Giá {sg.price:,.0f}; vùng mua {sg.buy_zone_low or 0:,.0f}–{sg.buy_zone_high or 0:,.0f}; dừng lỗ {sg.stop_loss or 0:,.0f}."))
            hist = sg.history or []
            if hist and hist[-1].get("date") == as_of:
                ev = hist[-1]["event"]
                if rule.kind == "stop_hit" and ev == "cat_lo":
                    out.append((f"stop:{sg.id}", f"{sg.ticker} chạm ngưỡng cắt lỗ", f"Giá {hist[-1]['price']:,.0f}; tín hiệu {sg.id} đóng."))
                if rule.kind == "target_hit" and ev in ("chot_loi", "chot_loi_mot_phan"):
                    out.append((f"tgt:{sg.id}", f"{sg.ticker} đạt mục tiêu ({ev})", f"Giá {hist[-1]['price']:,.0f}."))
    if rule.kind == "sector_flow":
        rrg = store.get_analysis("rrg", {}).get("items", [])
        for it in rrg:
            tr = it["trail"]
            if len(tr) >= 2:
                prev_q = "Leading" if tr[-2]["x"] >= 100 and tr[-2]["y"] >= 100 else "Weakening" if tr[-2]["x"] >= 100 else "Lagging" if tr[-2]["y"] < 100 else "Improving"
                if prev_q != it["quadrant"] and (not p.get("sector") or p.get("sector") == it["sector"]):
                    out.append((f"rrg:{it['sector']}:{as_of}", f"Ngành {it['sector']} chuyển sang {it['quadrant']}", f"Từ {prev_q} sang {it['quadrant']} trên bản đồ luân chuyển dòng tiền."))
    if rule.kind == "market_distribution":
        for w in store.get_analysis("reversal") or []:
            if w["type"] in ("phan_phoi", "thanh_khoan_tang_gia_dung", "keo_tru") and w["severity"] == "high":
                out.append((f"mkt:{w['type']}:{as_of}", w["title"], w["detail"]))
    if rule.kind == "screen":
        sc = db.get(SavedScreen, int(p.get("screen_id", 0))) if p.get("screen_id") else None
        if sc:
            try:
                m = evaluate(ft, sc.conditions)
                now_m = set(ft.loc[m].index)
                new = sorted(now_m - set(sc.last_matches or []))
                if new:
                    out.append((f"screen:{sc.id}:{as_of}", f"Bộ lọc '{sc.name}' có {len(new)} mã mới", ", ".join(new[:15])))
                sc.last_matches = sorted(now_m)
            except Exception as exc:
                log.warning("Lỗi bộ lọc %s: %s", sc.id, exc)
    if rule.kind == "news":
        from ..models import NewsItem
        q = select(NewsItem).where(NewsItem.impact >= int(p.get("min_impact", 4))).order_by(NewsItem.published_at.desc()).limit(20)
        for n in db.scalars(q).all():
            if rule.ticker and rule.ticker not in (n.tickers or []):
                continue
            if (datetime.utcnow() - n.published_at).days <= 2:
                out.append((f"news:{n.id}", n.title[:120], f"{n.source} – {n.published_at:%d/%m %H:%M}. Sắc thái: {n.sentiment}, mức ảnh hưởng {n.impact}/5."))
    return out


def run_alert_cycle(db: Session) -> dict:
    ft = store.get_analysis("features")
    if ft is None:
        return {"fired": 0}
    now = datetime.now()
    fired = 0
    for rule in db.scalars(select(AlertRule).where(AlertRule.enabled == True)).all():  # noqa: E712
        if _in_quiet(rule, now) and rule.priority != "high":
            continue
        if rule.last_fired_at and (now - rule.last_fired_at) < timedelta(minutes=rule.cooldown_minutes):
            continue
        try:
            hits = _evaluate_rule(db, rule, ft)
        except Exception as exc:
            log.warning("Lỗi đánh giá cảnh báo %s: %s", rule.id, exc)
            continue
        for key, title, body in hits:
            exists = db.scalar(select(AlertEvent).where(AlertEvent.user_id == rule.user_id, AlertEvent.dedupe_key == key))
            if exists:
                continue
            ev = AlertEvent(user_id=rule.user_id, rule_id=rule.id, dedupe_key=key, title=title, body=body, priority=rule.priority, channels_sent=["in_app"])
            db.add(ev)
            if "telegram" in (rule.channels or []):
                if send_telegram(f"[{rule.priority.upper()}] {title}\n{body}"):
                    ev.channels_sent = ["in_app", "telegram"]
            rule.last_fired_at = now
            fired += 1
    db.commit()
    return {"fired": fired}


def send_telegram(text: str) -> bool:
    s = get_settings()
    if not s.telegram_bot_token or not s.telegram_chat_id:
        return False
    try:
        r = httpx.post(f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage", json={"chat_id": s.telegram_chat_id, "text": text}, timeout=10)
        return r.status_code == 200
    except Exception:
        return False

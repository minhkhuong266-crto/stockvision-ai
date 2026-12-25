"""Tin tức, Copilot, Backtest, Giao dịch ảo, Nhật ký, Cảnh báo, Bộ lọc đã lưu, Admin, Cài đặt."""
from __future__ import annotations

import secrets
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, func, delete
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (User, NewsItem, ChatMessage, BacktestRun, PaperAccount, PaperOrder, JournalEntry, AlertRule, AlertEvent, SavedScreen, Setting, AuditLog, Signal, PriceBar)
from ..security import get_current_user, get_optional_user, hash_password, require_admin
from ..services.accounts import revoke_sessions
from ..services.store import store
from ..services import copilot, llm, paper
from ..services.alerts import run_alert_cycle, KINDS
from ..services.engine import recompute_all, get_weights
from ..services.data_sync import sync_all, data_freshness
from ..analysis.backtest import run_backtest, walk_forward
from ..analysis.strategies import STRATEGIES
from ..analysis.journal_ai import analyze_entries, periodic_report
from ..analysis.news_ai import POLICY_MAP
from ..analysis.market import DEFAULT_WEIGHTS
from ..analysis.rating import MAX_POINTS
from .common import wrap, analysis

router = APIRouter(prefix="/api", tags=["misc"])


# ----------------------------------------------------------------- tin tức
@router.get("/news")
def news(sector: str | None = None, sentiment: str | None = None, category: str | None = None, limit: int = 80, db: Session = Depends(get_db)):
    q = select(NewsItem).order_by(NewsItem.published_at.desc())
    if sentiment:
        q = q.where(NewsItem.sentiment == sentiment)
    if category:
        q = q.where(NewsItem.category == category)
    rows = db.scalars(q.limit(400)).all()
    if sector:
        rows = [n for n in rows if sector in (n.sectors or [])]
    items = [{"id": n.id, "title": n.title, "summary": n.summary, "source": n.source, "url": n.url, "published_at": n.published_at.isoformat(), "tickers": n.tickers, "sectors": n.sectors,
              "sentiment": n.sentiment, "impact": n.impact, "category": n.category, "analysis": n.analysis, "is_demo": n.is_demo} for n in rows[:limit]]
    policy = [n for n in rows if n.analysis and n.analysis.get("policy_impact")][:10]
    return wrap({"items": items, "policy": [{"title": n.title, "published_at": n.published_at.isoformat(), "impact": n.analysis["policy_impact"]} for n in policy],
                 "policy_map": POLICY_MAP, "categories": ["doanh_nghiep", "bao_cao_tai_chinh", "co_tuc", "co_dong_lon", "thi_truong", "chinh_sach", "vi_mo"]})


# ----------------------------------------------------------------- copilot
class AskIn(BaseModel):
    question: str


@router.post("/copilot/ask")
async def ask(body: AskIn, user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    res = await copilot.ask(db, body.question, user.id if user else None)
    m = store.meta()
    res.setdefault("as_of", m.get("as_of"))
    res.setdefault("is_demo", m.get("is_demo"))
    res.setdefault("answered_at", datetime.utcnow().isoformat())
    if user:
        db.add(ChatMessage(user_id=user.id, role="user", content=body.question))
        db.add(ChatMessage(user_id=user.id, role="assistant", content=res["answer"], meta={"kind": res["kind"], "llm_used": res["llm_used"]}))
        db.commit()
    return wrap(res)


@router.get("/copilot/history")
def chat_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(ChatMessage).where(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(60)).all()
    return wrap([{"role": m.role, "content": m.content, "meta": m.meta, "created_at": m.created_at.isoformat()} for m in reversed(rows)])


@router.get("/copilot/status")
def copilot_status():
    return wrap({**llm.status(), "sample_questions": ["Hôm nay thị trường có gì đáng chú ý?", "Dòng tiền đang chuyển sang ngành nào?", "Phân tích toàn diện cổ phiếu FPT",
                                                      "So sánh HPG, HSG và NKG", "Cổ phiếu nào đang chuẩn bị vượt nền?", "Tại sao FPT giảm mạnh hôm nay?",
                                                      "Danh mục của tôi đang có rủi ro gì?", "Nếu VN-Index giảm 5% thì danh mục của tôi bị ảnh hưởng thế nào?",
                                                      "Với 100 triệu đồng, hãy mô phỏng các phương án phân bổ vốn theo ba mức rủi ro", "Tổng hợp tin quan trọng liên quan cổ phiếu tôi đang nắm giữ", "RSI là gì?"],
                 "glossary": copilot.GLOSSARY})


# ----------------------------------------------------------------- backtest
class BacktestIn(BaseModel):
    tickers: list[str] | None = None
    strategies: list[str] = ["breakout", "pullback", "trend_following"]
    initial_capital: float = 500_000_000
    start: str | None = None
    end: str | None = None
    fee_rate: float = 0.0015
    sell_tax_rate: float = 0.001
    slippage_pct: float = 0.003
    position_pct: float = 0.15
    max_positions: int = 6
    stop_atr_mult: float | None = None
    trailing_atr_mult: float | None = None
    max_hold_days: int = 30
    max_volume_share: float = 0.05
    require_market_ok: bool = True
    settlement_days: int = 2
    walk_forward: bool = False


@router.post("/backtest/run")
def backtest(body: BacktestIn, user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    params = body.model_dump()
    wf = params.pop("walk_forward")
    res = run_backtest(store, params)
    if "error" in res:
        raise HTTPException(400, res["error"])
    if wf:
        res["walk_forward"] = walk_forward(store, params)
    run = BacktestRun(user_id=user.id if user else None, params=params, summary=res["summary"])
    db.add(run)
    db.commit()
    res["run_id"] = run.id
    return wrap(res)


@router.get("/backtest/runs")
def runs(user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    q = select(BacktestRun).order_by(BacktestRun.id.desc()).limit(30)
    if user:
        q = q.where(BacktestRun.user_id == user.id)
    return wrap([{"id": r.id, "created_at": r.created_at.isoformat(), "params": r.params, "summary": r.summary} for r in db.scalars(q).all()])


@router.get("/backtest/strategies")
def strategies():
    idx = store.raw("VNINDEX")
    return wrap({"strategies": [{"key": k, "name": v[0], "doc": (v[1].__doc__ or "").strip()} for k, v in STRATEGIES.items()], "data_from": str(idx["date"].iloc[0]), "data_to": str(idx["date"].iloc[-1])})


# ----------------------------------------------------------------- giao dịch ảo
class OrderIn(BaseModel):
    ticker: str
    side: str
    quantity: float
    order_type: str = "MP"
    limit_price: float | None = None


def _acc(db: Session, user: User) -> PaperAccount:
    acc = db.scalar(select(PaperAccount).where(PaperAccount.user_id == user.id).order_by(PaperAccount.id))
    if not acc:
        acc = PaperAccount(user_id=user.id)
        db.add(acc)
        db.commit()
        db.refresh(acc)
    return acc


@router.get("/paper")
def paper_summary(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = _acc(db, user)
    s = paper.summary(db, acc)
    orders = db.scalars(select(PaperOrder).where(PaperOrder.account_id == acc.id).order_by(PaperOrder.id.desc()).limit(100)).all()
    s["orders"] = [{"id": o.id, "ticker": o.ticker, "side": o.side, "quantity": o.quantity, "order_type": o.order_type, "limit_price": o.limit_price, "fill_price": o.fill_price,
                    "fee": o.fee, "tax": o.tax, "status": o.status, "reason": o.reason, "trade_date": str(o.trade_date), "created_at": o.created_at.isoformat()} for o in orders]
    return wrap(s)


@router.post("/paper/orders")
def paper_order(body: OrderIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = _acc(db, user)
    if body.side not in ("buy", "sell"):
        raise HTTPException(400, "side phải là buy/sell")
    o = paper.place_order(db, acc, body.ticker, body.side, body.quantity, body.order_type, body.limit_price)
    return wrap({"id": o.id, "status": o.status, "reason": o.reason, "fill_price": o.fill_price, "fee": o.fee, "tax": o.tax})


class ResetIn(BaseModel):
    initial_cash: float = 100_000_000


@router.post("/paper/reset")
def paper_reset(body: ResetIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = _acc(db, user)
    db.execute(delete(PaperOrder).where(PaperOrder.account_id == acc.id))
    acc.initial_cash = acc.cash = body.initial_cash
    acc.created_at = datetime.utcnow()
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- nhật ký
class JournalIn(BaseModel):
    ticker: str
    side: str
    trade_date: date
    price: float
    quantity: float
    reason: str = ""
    plan: str = ""
    planned_stop: float | None = None
    planned_target: float | None = None
    emotion_before: str = ""
    emotion_after: str = ""
    mistakes: str = ""
    outcome_pct: float | None = None
    strategy: str = ""


@router.get("/journal")
def journal(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(JournalEntry).where(JournalEntry.user_id == user.id).order_by(JournalEntry.trade_date.desc(), JournalEntry.id.desc())).all()
    # Tổng tài sản các danh mục của người dùng để phát hiện lỗi "tập trung vốn"
    from .portfolio import _summary
    from ..models import Portfolio
    pfs = db.scalars(select(Portfolio).where(Portfolio.user_id == user.id)).all()
    total_equity = sum(_summary(pf)["equity"] for pf in pfs) or None
    an = analyze_entries(rows, store, total_equity)
    return wrap({"entries": [{c: getattr(e, c) for c in ("id", "ticker", "side", "price", "quantity", "reason", "plan", "planned_stop", "planned_target", "emotion_before", "emotion_after", "mistakes", "outcome_pct", "strategy")} | {"trade_date": str(e.trade_date)} for e in rows],
                 "analysis": an, "weekly": periodic_report(rows, store, "week"), "monthly": periodic_report(rows, store, "month")})


@router.post("/journal")
def add_journal(body: JournalIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.add(JournalEntry(user_id=user.id, **body.model_dump()))
    db.commit()
    return {"ok": True}


@router.delete("/journal/{jid}")
def del_journal(jid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    e = db.get(JournalEntry, jid)
    if e and e.user_id == user.id:
        db.delete(e)
        db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- cảnh báo
class RuleIn(BaseModel):
    name: str
    kind: str
    ticker: str | None = None
    params: dict = {}
    channels: list[str] = ["in_app"]
    priority: str = "normal"
    quiet_from: str | None = None
    quiet_to: str | None = None
    cooldown_minutes: int = 60
    enabled: bool = True


@router.get("/alerts")
def alerts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rules = db.scalars(select(AlertRule).where(AlertRule.user_id == user.id).order_by(AlertRule.id.desc())).all()
    events = db.scalars(select(AlertEvent).where(AlertEvent.user_id == user.id).order_by(AlertEvent.id.desc()).limit(100)).all()
    s = get_settings()
    return wrap({"rules": [{c: getattr(r, c) for c in ("id", "name", "kind", "ticker", "params", "channels", "priority", "quiet_from", "quiet_to", "cooldown_minutes", "enabled")} | {"last_fired_at": r.last_fired_at.isoformat() if r.last_fired_at else None} for r in rules],
                 "events": [{"id": e.id, "title": e.title, "body": e.body, "priority": e.priority, "channels_sent": e.channels_sent, "read": e.read, "created_at": e.created_at.isoformat()} for e in events],
                 "kinds": KINDS, "channels": {"in_app": True, "telegram": bool(s.telegram_bot_token), "email": False, "zalo": False, "push": False},
                 "unread": sum(1 for e in events if not e.read)})


@router.post("/alerts/rules")
def add_rule(body: RuleIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.kind not in KINDS:
        raise HTTPException(400, "Loại cảnh báo không hợp lệ")
    r = AlertRule(user_id=user.id, **body.model_dump())
    db.add(r)
    db.commit()
    run_alert_cycle(db)
    return {"id": r.id}


@router.patch("/alerts/rules/{rid}")
def toggle_rule(rid: int, enabled: bool, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.get(AlertRule, rid)
    if r and r.user_id == user.id:
        r.enabled = enabled
        db.commit()
    return {"ok": True}


@router.delete("/alerts/rules/{rid}")
def del_rule(rid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.get(AlertRule, rid)
    if r and r.user_id == user.id:
        db.execute(delete(AlertEvent).where(AlertEvent.rule_id == rid))
        db.delete(r)
        db.commit()
    return {"ok": True}


@router.post("/alerts/read")
def mark_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    for e in db.scalars(select(AlertEvent).where(AlertEvent.user_id == user.id, AlertEvent.read == False)).all():  # noqa: E712
        e.read = True
    db.commit()
    return {"ok": True}


@router.post("/alerts/run")
def run_alerts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return run_alert_cycle(db)


# ----------------------------------------------------------------- bộ lọc đã lưu
class ScreenIn(BaseModel):
    name: str
    conditions: dict
    alert_enabled: bool = False
    shared: bool = False


@router.get("/screens")
def screens(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(SavedScreen).where((SavedScreen.user_id == user.id) | (SavedScreen.shared == True)).order_by(SavedScreen.id.desc())).all()  # noqa: E712
    return wrap([{"id": s.id, "name": s.name, "conditions": s.conditions, "alert_enabled": s.alert_enabled, "shared": s.shared, "mine": s.user_id == user.id, "last_matches": s.last_matches} for s in rows])


@router.post("/screens")
def save_screen(body: ScreenIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = SavedScreen(user_id=user.id, **body.model_dump())
    db.add(s)
    db.commit()
    db.refresh(s)
    if body.alert_enabled:
        db.add(AlertRule(user_id=user.id, name=f"Bộ lọc: {body.name}", kind="screen", params={"screen_id": s.id}, channels=["in_app"]))
        db.commit()
    return {"id": s.id}


@router.delete("/screens/{sid}")
def del_screen(sid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(SavedScreen, sid)
    if s and s.user_id == user.id:
        db.delete(s)
        db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- cài đặt / admin
@router.get("/system")
def system(db: Session = Depends(get_db)):
    s = get_settings()
    return wrap({"app": s.app_name, "version": s.app_version, "algo_version": s.algo_version, "data": store.meta(), "freshness": data_freshness(db), "llm": llm.status(),
                 "weights": get_weights(db), "default_weights": {"market_health": DEFAULT_WEIGHTS, "rating": MAX_POINTS},
                 "fees": {"fee_rate": s.fee_rate, "sell_tax_rate": s.sell_tax_rate, "lot_size": s.lot_size}})


class WeightsIn(BaseModel):
    market_health: dict | None = None
    rating: dict | None = None


@router.put("/admin/weights")
def set_weights(body: WeightsIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(Setting, "weights")
    cur = dict(row.value) if row else {}

    def _validate(name: str, given: dict, allowed: dict) -> dict:
        w = {k: float(v) for k, v in given.items() if k in allowed}
        missing = set(allowed) - set(w)
        if missing:
            raise HTTPException(400, f"Thiếu trọng số {name}: {', '.join(sorted(missing))}")
        if any(v < 0 for v in w.values()):
            raise HTTPException(400, f"Trọng số {name} không được âm")
        if abs(sum(w.values()) - 100) > 0.01:
            raise HTTPException(400, f"Tổng trọng số {name} phải bằng 100 (hiện {sum(w.values()):g})")
        return w

    if body.market_health:
        cur["market_health"] = _validate("sức khỏe thị trường", body.market_health, DEFAULT_WEIGHTS)
    if body.rating:
        cur["rating"] = _validate("xếp hạng", body.rating, MAX_POINTS)
    if row is None:
        row = Setting(key="weights", value=cur)
        db.add(row)
    else:
        row.value = cur
    db.add(AuditLog(user_id=admin.id, action="set_weights", detail=cur))
    db.commit()
    recompute_all(db, scan_signals=False)
    return wrap(cur)


@router.post("/admin/recompute")
def recompute(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return wrap(recompute_all(db))


@router.post("/admin/sync")
def sync(full: bool = False, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        st = sync_all(db, full=full)
        store.error = None
    except Exception as exc:
        store.error = str(exc)
        raise HTTPException(status_code=502, detail=f"Đồng bộ thất bại: {store.error}") from exc
    store.load_from_db(db)
    calc = recompute_all(db) if store.state.raw else None
    return wrap({"sync": st, "compute": calc})


@router.get("/admin/overview")
def admin_overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User).order_by(User.id)).all()
    logs = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(50)).all()
    return wrap({"users": [{"id": u.id, "email": u.email, "phone": u.phone, "full_name": u.full_name, "role": u.role, "mode": u.mode, "created_at": u.created_at.isoformat(),
                            "is_active": u.is_active, "is_verified": bool(u.is_verified), "plan": u.plan or "free", "totp_enabled": bool(u.totp_enabled),
                            "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None} for u in users],
                 "counts": {"signals": db.scalar(select(func.count()).select_from(Signal)), "bars": db.scalar(select(func.count()).select_from(PriceBar)), "news": db.scalar(select(func.count()).select_from(NewsItem)), "alerts": db.scalar(select(func.count()).select_from(AlertEvent))},
                 "audit": [{"id": l.id, "user_id": l.user_id, "action": l.action, "detail": l.detail, "created_at": l.created_at.isoformat()} for l in logs],
                 "data_source": (db.get(Setting, "data_source") or Setting(value={})).value, "llm": llm.status(), "api_cost_note": "Chi phí LLM phụ thuộc nhà cung cấp; xem docs/chi-phi-van-hanh.md"})


@router.patch("/admin/users/{uid}")
def admin_user(uid: int, role: str | None = None, is_active: bool | None = None, plan: str | None = None, is_verified: bool | None = None,
               admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Không có người dùng")
    if u.id == admin.id and (role == "user" or is_active is False):
        raise HTTPException(400, "Không thể tự hạ quyền hoặc tự khóa tài khoản của chính mình")
    if role in ("user", "admin"):
        u.role = role
    if is_active is not None:
        u.is_active = is_active
        if not is_active:  # khóa tài khoản = đăng xuất khỏi mọi thiết bị
            revoke_sessions(db, u.id)
    if plan in ("free", "pro"):
        u.plan = plan
    if is_verified is not None:
        u.is_verified = is_verified
    db.add(AuditLog(user_id=admin.id, action="admin_user", detail={"uid": uid, "role": role, "is_active": is_active, "plan": plan, "is_verified": is_verified}))
    db.commit()
    return {"ok": True}


@router.post("/admin/users/{uid}/reset-password")
def admin_reset_password(uid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Cấp mật khẩu tạm cho người dùng (dùng khi máy chủ chưa gửi được email). Mật khẩu chỉ hiển thị một lần cho quản trị viên."""
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Không có người dùng")
    temp = "Sv" + secrets.token_urlsafe(9) + str(secrets.randbelow(10))
    u.password_hash, u.password_changed_at = hash_password(temp), datetime.utcnow()
    u.failed_logins, u.locked_until = 0, None
    n = revoke_sessions(db, u.id)
    db.add(AuditLog(user_id=admin.id, action="admin_reset_password", detail={"uid": uid, "revoked": n}))
    db.commit()
    return {"temp_password": temp, "email": u.email, "note": "Gửi mật khẩu này cho người dùng qua kênh riêng và yêu cầu đổi ngay sau khi đăng nhập."}

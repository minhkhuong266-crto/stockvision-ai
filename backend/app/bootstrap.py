"""Khởi tạo: tạo bảng, tài khoản thử nghiệm, đồng bộ dữ liệu, tính toán phân tích."""
from __future__ import annotations

import logging

from sqlalchemy import select

from .config import get_settings
from .database import Base, engine, SessionLocal, ensure_schema
from . import models  # noqa: F401  (đăng ký bảng)
from .models import AuditLog, User, Portfolio, Transaction, PaperAccount
from .security import hash_password, verify_password
from .services.data_sync import sync_all
from .services.engine import recompute_all
from .services.store import store

log = logging.getLogger("stockvision.bootstrap")

TEST_ACCOUNTS = [("admin@stockvision.local", "Admin123!", "Quản trị viên", "admin"), ("demo@stockvision.local", "Demo123!", "Nhà đầu tư demo", "user")]


def init_db() -> list[str]:
    """Tạo bảng còn thiếu và nâng cấp bảng cũ. Nhanh, không phụ thuộc dữ liệu thị trường -> đăng nhập dùng được ngay."""
    Base.metadata.create_all(bind=engine)
    added = ensure_schema()
    if added:
        log.info("Đã nâng cấp lược đồ CSDL: %s", ", ".join(added))
    return added


def lock_test_accounts(db) -> list[str]:
    """Production: tài khoản thử còn sót trong CSDL mà vẫn dùng mật khẩu mặc định (công khai trong mã nguồn) bị khóa và
    thu hồi mọi phiên. Tài khoản đã đổi mật khẩu thì giữ nguyên."""
    from .services.accounts import revoke_sessions
    locked = []
    for email, pw, _name, _role in TEST_ACCOUNTS:
        u = db.scalar(select(User).where(User.email == email))
        if u and u.is_active and verify_password(pw, u.password_hash):
            u.is_active = False
            revoke_sessions(db, u.id)
            db.add(AuditLog(user_id=u.id, action="lock_test_account", detail={"reason": "production"}))
            locked.append(email)
    if locked:
        db.commit()
        log.warning("Đã khóa tài khoản thử còn mật khẩu mặc định (máy chủ đang ở chế độ production): %s", ", ".join(locked))
    return locked


def ensure_test_accounts(db) -> None:
    """Tài khoản thử nghiệm chỉ dành cho phát triển/kiểm thử. Production (ENVIRONMENT=production) không tự tạo
    và khóa những tài khoản thử đã có sẵn."""
    from datetime import timedelta
    if not get_settings().should_seed_test_accounts:
        lock_test_accounts(db)
        return
    for email, pw, name, role in TEST_ACCOUNTS:
        u = db.scalar(select(User).where(User.email == email))
        if not u:
            u = User(email=email, full_name=name, password_hash=hash_password(pw), role=role, mode="pro" if role == "admin" else "beginner", is_verified=True)
            db.add(u)
            db.flush()
            # danh mục mẫu cho tài khoản demo
            if role == "user" and store.as_of:
                pf = Portfolio(user_id=u.id, name="Danh mục thực tế (mẫu)", kind="real", cash=0)
                db.add(pf)
                db.flush()
                d0 = store.as_of - timedelta(days=90)
                db.add(Transaction(portfolio_id=pf.id, ticker="CASH", side="deposit", quantity=1, price=300_000_000, trade_date=d0, note="Nạp tiền ban đầu"))
                for t, qty, days in (("FPT", 500, 80), ("HPG", 2000, 70), ("VCB", 600, 60), ("SSI", 1500, 30)):
                    df = store.raw(t)
                    row = df[df["date"] >= store.as_of - timedelta(days=days)].iloc[0]
                    db.add(Transaction(portfolio_id=pf.id, ticker=t, side="buy", quantity=qty, price=float(row["close"]), trade_date=row["date"], note="Giao dịch mẫu"))
                db.add(PaperAccount(user_id=u.id))
    db.commit()


_last_refresh_try: float | None = None  # None = chưa hỏi lần nào (đồng hồ monotonic có thể rất nhỏ trên máy vừa khởi động)
REFRESH_RETRY_SECONDS = 20 * 60


def refresh_if_new_session(force: bool = False) -> dict | None:
    """Nguồn thật: khi nguồn đã có nến của một phiên chưa lưu thì nạp phần còn thiếu và tính lại.

    Gọi định kỳ từ tác vụ nền. Trả None khi chưa có gì mới (hoặc đang dùng dữ liệu mô phỏng). Mỗi lần chỉ tốn một
    lượt hỏi chỉ số; hỏi lại sớm nhất sau 20 phút để ngày nghỉ lễ không gọi nguồn liên tục.
    """
    global _last_refresh_try
    import time as _time
    from datetime import timedelta
    from sqlalchemy import func
    from .models import PriceBar
    from .providers import get_provider
    from .services.data_sync import last_closed_session

    prov = get_provider()
    if prov.mode != "REAL":
        return None
    db = SessionLocal()
    try:
        last = db.scalar(select(func.max(PriceBar.date)).where(PriceBar.ticker == "VNINDEX"))
        if last is not None and last >= last_closed_session():
            return None
        if not force and _last_refresh_try is not None and _time.monotonic() - _last_refresh_try < REFRESH_RETRY_SECONDS:
            return None
        _last_refresh_try = _time.monotonic()
        if last is not None:
            try:
                fresh = prov.get_daily_bars("VNINDEX", last + timedelta(days=1), last_closed_session())
            except Exception as exc:
                log.warning("Chưa hỏi được nguồn về phiên mới: %s", exc)
                return None
            if fresh is None or fresh.empty:
                return None  # nguồn chưa có phiên mới (chưa cập nhật hoặc ngày nghỉ)
        try:
            stats = sync_all(db)
            store.error = None
        except Exception as exc:
            if not store.state.raw:
                store.error = str(exc)
            log.error("Tự đồng bộ phiên mới thất bại: %s", exc)
            return None
        store.load_from_db(db)
        calc = recompute_all(db) if store.state.raw else None
        log.info("Đã nạp phiên mới: %s", {k: stats.get(k) for k in ("bars_added", "fundamentals", "news")})
        return {"sync": stats, "compute": calc}
    finally:
        db.close()


def startup(scan_signals: bool = True) -> dict:
    init_db()
    db = SessionLocal()
    try:
        try:
            stats = sync_all(db)
            store.error = None
        except Exception as exc:
            # Nguồn thật lỗi (thiếu khóa, mạng...): không rơi về dữ liệu mô phỏng, báo lỗi cho API/giao diện.
            store.error = str(exc)
            stats = {"error": store.error}
            log.error("Không đồng bộ được dữ liệu: %s", store.error)
        store.load_from_db(db)
        ensure_test_accounts(db)
        if not store.state.raw:
            log.error("Kho dữ liệu rỗng – bỏ qua bước tính toán. Kiểm tra DATA_PROVIDER và khóa nguồn trong backend/.env.")
            return {"sync": stats, "compute": None}
        calc = recompute_all(db, scan_signals=scan_signals)
        return {"sync": stats, "compute": calc}
    finally:
        db.close()

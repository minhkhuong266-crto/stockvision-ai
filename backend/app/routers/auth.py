"""Tài khoản: đăng ký + xác thực email (OTP), đăng nhập (email/SĐT + mật khẩu, Google), 2FA, phiên/thiết bị,
quên/đổi mật khẩu, đổi email, hồ sơ, xóa tài khoản."""
from __future__ import annotations

import math
import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, field_validator
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (AlertEvent, AlertRule, AuditLog, AuthSession, BacktestRun, ChatMessage, JournalEntry, OtpCode, PaperAccount, PaperOrder,
                      Portfolio, SavedScreen, User, Watchlist)
from ..security import (Auth, auth_limiter, backup_code_hash, create_challenge, get_auth, get_current_user, hash_password, new_backup_codes,
                        normalize_phone, oauth2, read_challenge, sha256, totp_new_secret, totp_uri, totp_verify, validate_password, verify_password)
from ..services import mailer
from ..services.accounts import (apply_admin_list, audit, check_otp, create_session, ensure_paper_account, google_find_or_create, issue_otp,
                                 otp_meta, revoke_sessions, rotate_session, session_out, user_out, utcnow, verify_google_credential)

router = APIRouter(prefix="/api/auth", tags=["auth"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_DUMMY_HASH = hash_password("khong-ai-dung-mat-khau-nay")  # để thời gian phản hồi không lộ email có tồn tại hay không
MAX_AVATAR_CHARS = 400_000


def _clean_email(v: str) -> str:
    v = (v or "").strip().lower()
    if not EMAIL_RE.match(v) or len(v) > 255:
        raise ValueError("Email không hợp lệ")
    return v


class _EmailModel(BaseModel):
    email: str

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return _clean_email(v)


class RegisterIn(_EmailModel):
    password: str
    full_name: str = ""
    phone: str | None = None
    accept_terms: bool = False
    client: str = "web"


class VerifyIn(_EmailModel):
    code: str
    remember: bool = True
    client: str = "web"


class ResendIn(_EmailModel):
    purpose: str = "verify_email"


class TwoFactorLoginIn(BaseModel):
    challenge: str
    code: str


class RefreshIn(BaseModel):
    refresh_token: str


class LogoutIn(BaseModel):
    refresh_token: str | None = None


class LogoutAllIn(BaseModel):
    keep_current: bool = True


class ResetIn(_EmailModel):
    code: str
    new_password: str


class ChangePasswordIn(BaseModel):
    current_password: str = ""
    new_password: str


class ChangeEmailIn(BaseModel):
    new_email: str
    password: str = ""

    @field_validator("new_email")
    @classmethod
    def _email(cls, v: str) -> str:
        return _clean_email(v)


class ChangeEmailConfirmIn(BaseModel):
    new_email: str
    code: str

    @field_validator("new_email")
    @classmethod
    def _email(cls, v: str) -> str:
        return _clean_email(v)


class ProfileIn(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    mode: str | None = None
    risk_per_trade: float | None = None
    avatar: str | None = None  # data URL ảnh; chuỗi rỗng = xóa ảnh


class DeleteIn(BaseModel):
    password: str = ""
    confirm: str = ""


class CodeIn(BaseModel):
    code: str


class Disable2faIn(BaseModel):
    password: str = ""
    code: str


class GoogleIn(BaseModel):
    credential: str
    remember: bool = True
    client: str = "web"


# ------------------------------------------------------------------ tiện ích
def _by_identifier(db: Session, identifier: str) -> User | None:
    ident = (identifier or "").strip()
    if "@" in ident:
        return db.scalar(select(User).where(User.email == ident.lower()))
    try:
        phone = normalize_phone(ident)
    except HTTPException:
        return None
    return db.scalar(select(User).where(User.phone == phone)) if phone else None


def _check_lock(u: User) -> None:
    now = utcnow()
    if u.locked_until and u.locked_until > now:
        mins = max(1, math.ceil((u.locked_until - now).total_seconds() / 60))
        raise HTTPException(429, f"Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau {mins} phút hoặc dùng Quên mật khẩu.")


def _count_failure(db: Session, u: User, request: Request) -> None:
    s = get_settings()
    u.failed_logins = (u.failed_logins or 0) + 1
    if u.failed_logins >= s.login_max_failures:
        u.failed_logins = 0
        u.locked_until = utcnow() + timedelta(minutes=s.login_lock_minutes)
        audit(db, u.id, "login_locked", request)
    db.commit()


def _second_factor_ok(u: User, code: str) -> bool:
    """Mã TOTP 6 số (không dùng lại trong cùng bước thời gian) hoặc một mã dự phòng (dùng một lần)."""
    if not u.totp_enabled or not u.totp_secret:
        return False
    step = totp_verify(u.totp_secret, code, u.totp_last_step or 0)
    if step:
        u.totp_last_step = step
        return True
    h = backup_code_hash(code)
    codes = list(u.backup_codes or [])
    if h in codes:
        u.backup_codes = [c for c in codes if c != h]
        return True
    return False


def _finish_login(db: Session, u: User, request: Request, *, remember: bool, client: str, method: str) -> dict:
    if u.totp_enabled:
        return {"need_2fa": True, "challenge": create_challenge(u.id, "2fa", remember=remember, client=client, method=method)}
    return create_session(db, u, request, remember=remember, client=client, method=method)


def _truthy(v) -> bool:
    return v if isinstance(v, bool) else str(v).strip().lower() in ("1", "true", "yes", "on")


async def _login_payload(request: Request) -> dict:
    """Nhận cả JSON (ứng dụng) lẫn form-urlencoded chuẩn OAuth2 (Swagger "Authorize", công cụ dòng lệnh)."""
    try:
        data = await request.json() if "application/json" in request.headers.get("content-type", "") else dict(await request.form())
    except Exception:
        raise HTTPException(400, "Dữ liệu đăng nhập không hợp lệ")
    if not isinstance(data, dict):
        raise HTTPException(400, "Dữ liệu đăng nhập không hợp lệ")
    return data


REGISTRATION_CLOSED = "Máy chủ này đang đóng đăng ký tài khoản mới. Tài khoản đã có vẫn đăng nhập bình thường."


# ------------------------------------------------------------------ cấu hình công khai
@router.get("/config")
def auth_config():
    """Cho giao diện biết máy chủ hỗ trợ những cách đăng nhập nào (không cần build lại khi đổi cấu hình)."""
    s = get_settings()
    return {"google_client_id": (s.google_client_id or "").strip() or None, "email_enabled": s.email_enabled, "verification_required": s.verification_required,
            "password_reset": s.email_enabled or s.dev_codes, "dev_codes": s.dev_codes, "test_accounts": s.should_seed_test_accounts,
            "registration_open": s.allow_registration,
            "otp_resend_seconds": s.otp_resend_seconds, "environment": "production" if s.is_production else "development"}


# ------------------------------------------------------------------ đăng ký + xác thực email
@router.post("/register", dependencies=[Depends(auth_limiter)])
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    s = get_settings()
    if not s.allow_registration:
        raise HTTPException(403, REGISTRATION_CLOSED)
    if not body.accept_terms:
        raise HTTPException(400, "Bạn cần đồng ý với Điều khoản sử dụng và Chính sách bảo mật")
    phone = normalize_phone(body.phone)
    validate_password(body.password, email=body.email, phone=phone or "")
    name = body.full_name.strip()[:120]
    u = db.scalar(select(User).where(User.email == body.email))
    # Email chưa xác thực và chưa từng đăng nhập có thể bị người khác "giữ chỗ": cho đăng ký lại (ghi đè) rồi xác thực OTP.
    if u and not (s.verification_required and not u.is_verified and u.last_login_at is None):
        raise HTTPException(400, "Email đã được đăng ký. Hãy đăng nhập hoặc dùng Quên mật khẩu.")
    if phone:
        other = db.scalar(select(User).where(User.phone == phone))
        if other and (u is None or other.id != u.id):
            raise HTTPException(400, "Số điện thoại đã được dùng cho tài khoản khác")
    now = utcnow()
    if u is None:
        u = User(email=body.email, is_verified=False)
        db.add(u)
    u.full_name, u.phone, u.password_hash, u.password_changed_at, u.accepted_terms_at = name, phone, hash_password(body.password), now, now
    db.flush()
    ensure_paper_account(db, u)
    audit(db, u.id, "register", request)
    db.commit()
    if s.verification_required:
        code = issue_otp(db, u.email, "verify_email", u.id, quiet=True)
        return {"need_verify": True, "email": u.email, **otp_meta(code)}
    client = body.client
    return {"need_verify": False, **create_session(db, u, request, remember=True, client=client)}


@router.post("/verify-email", dependencies=[Depends(auth_limiter)])
def verify_email(body: VerifyIn, request: Request, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == body.email))
    if not u or not u.is_active:
        raise HTTPException(400, "Mã đã hết hạn hoặc chưa được gửi. Hãy bấm gửi lại mã.")
    check_otp(db, u.email, "verify_email", body.code)
    u.is_verified = True
    apply_admin_list(u)
    audit(db, u.id, "verify_email", request)
    db.commit()
    return _finish_login(db, u, request, remember=body.remember, client=body.client, method="otp")


@router.post("/resend-code", dependencies=[Depends(auth_limiter)])
def resend_code(body: ResendIn, db: Session = Depends(get_db)):
    """Gửi lại mã. Luôn trả cùng một dạng phản hồi để không lộ email nào đã đăng ký."""
    if body.purpose not in ("verify_email", "reset_password"):
        raise HTTPException(400, "Loại mã không hợp lệ")
    s = get_settings()
    if not (s.email_enabled or s.dev_codes):
        raise HTTPException(503, "Máy chủ chưa cấu hình gửi email")
    u = db.scalar(select(User).where(User.email == body.email))
    code = None
    if u and u.is_active and (body.purpose == "reset_password" or not u.is_verified):
        code = issue_otp(db, u.email, body.purpose, u.id)
    return {"sent": True, **otp_meta(code)}


# ------------------------------------------------------------------ đăng nhập
@router.post("/login", dependencies=[Depends(auth_limiter)],
             summary="Đăng nhập bằng email hoặc số điện thoại + mật khẩu",
             description="JSON `{identifier, password, remember?, client?}` hoặc form OAuth2 `username`/`password`. "
                         "Trả token, hoặc `{need_2fa, challenge}` nếu bật 2FA, hoặc lỗi 403 `need_verify` nếu email chưa xác thực.")
def login(request: Request, data: dict = Depends(_login_payload), db: Session = Depends(get_db)):
    s = get_settings()
    identifier = str(data.get("identifier") or data.get("username") or data.get("email") or "")
    password = str(data.get("password") or "")
    remember = _truthy(data.get("remember", True))
    client = str(data.get("client") or "web")
    u = _by_identifier(db, identifier)
    if u:
        _check_lock(u)
    if not u or not u.password_hash or not verify_password(password, u.password_hash):
        if u:
            _count_failure(db, u, request)
        else:
            verify_password(password, _DUMMY_HASH)
        raise HTTPException(401, "Sai tài khoản hoặc mật khẩu")
    if not u.is_active:
        raise HTTPException(403, "Tài khoản đã bị khóa. Liên hệ quản trị viên.")
    if s.verification_required and not u.is_verified:
        code = issue_otp(db, u.email, "verify_email", u.id, quiet=True)
        raise HTTPException(403, detail={"code": "need_verify", "message": "Tài khoản chưa xác thực email. Nhập mã 6 số đã gửi tới email của bạn.",
                                         "email": u.email, **otp_meta(code)})
    apply_admin_list(u)
    return _finish_login(db, u, request, remember=remember, client=client, method="password")


@router.post("/2fa/login", dependencies=[Depends(auth_limiter)])
def two_factor_login(body: TwoFactorLoginIn, request: Request, db: Session = Depends(get_db)):
    data = read_challenge(body.challenge, "2fa")
    u = db.get(User, int(data["sub"]))
    if not u or not u.is_active:
        raise HTTPException(401, "Phiên xác thực không hợp lệ")
    _check_lock(u)
    if not _second_factor_ok(u, body.code):
        _count_failure(db, u, request)
        raise HTTPException(401, "Mã xác thực không đúng")
    return create_session(db, u, request, remember=bool(data.get("remember", True)), client=str(data.get("client") or "web"), method=str(data.get("method") or "password"))


@router.post("/google", dependencies=[Depends(auth_limiter)])
def google_login(body: GoogleIn, request: Request, db: Session = Depends(get_db)):
    data = verify_google_credential(body.credential)
    u, created = google_find_or_create(db, data)
    if created and not get_settings().allow_registration:
        db.rollback()  # tài khoản vừa tạo chưa được ghi -> bỏ hẳn
        raise HTTPException(403, REGISTRATION_CLOSED)
    if not u.is_active:
        raise HTTPException(403, "Tài khoản đã bị khóa. Liên hệ quản trị viên.")
    apply_admin_list(u)
    if created:
        audit(db, u.id, "register", request, method="google")
    db.commit()
    return _finish_login(db, u, request, remember=body.remember, client=body.client, method="google")


@router.post("/refresh")
def refresh(body: RefreshIn, request: Request, db: Session = Depends(get_db)):
    return rotate_session(db, body.refresh_token, request)


@router.post("/logout")
def logout(request: Request, body: LogoutIn | None = None, token: str | None = Depends(oauth2), db: Session = Depends(get_db)):
    """Thu hồi phiên hiện tại. Chấp nhận cả khi access token đã hết hạn (dùng refresh token để nhận diện phiên)."""
    sid = None
    if body and body.refresh_token and "." in body.refresh_token:
        sid = body.refresh_token.split(".", 1)[0]
    elif token:
        try:
            sid = get_auth(token, db).session.id
        except HTTPException:
            sid = None
    sess = db.get(AuthSession, sid) if sid else None
    if sess and sess.revoked_at is None:
        if body and body.refresh_token:  # phải khớp bí mật mới được thu hồi
            secret_hash = sha256(body.refresh_token.split(".", 1)[1])
            if secret_hash not in (sess.refresh_hash, sess.prev_refresh_hash):
                return {"ok": True}
        sess.revoked_at = utcnow()
        audit(db, sess.user_id, "logout", request)
        db.commit()
    return {"ok": True}


@router.post("/logout-all")
def logout_all(request: Request, body: LogoutAllIn | None = None, auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    keep = body.keep_current if body else True
    n = revoke_sessions(db, auth.user.id, except_sid=auth.session.id if keep else None)
    audit(db, auth.user.id, "logout_all", request, revoked=n)
    db.commit()
    return {"ok": True, "revoked": n}


@router.get("/sessions")
def sessions(auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    now = utcnow()
    rows = db.scalars(select(AuthSession).where(AuthSession.user_id == auth.user.id, AuthSession.revoked_at.is_(None), AuthSession.expires_at > now)
                      .order_by(AuthSession.last_used_at.desc())).all()
    return {"sessions": [session_out(r, auth.session.id) for r in rows]}


@router.post("/sessions/{sid}/revoke")
@router.delete("/sessions/{sid}")
def revoke_session(sid: str, request: Request, auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    sess = db.get(AuthSession, sid)
    if not sess or sess.user_id != auth.user.id:
        raise HTTPException(404, "Không tìm thấy phiên đăng nhập")
    if sess.revoked_at is None:
        sess.revoked_at = utcnow()
        audit(db, auth.user.id, "revoke_session", request, device=sess.device)
        db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ mật khẩu
@router.post("/forgot-password", dependencies=[Depends(auth_limiter)])
def forgot_password(body: _EmailModel, request: Request, db: Session = Depends(get_db)):
    s = get_settings()
    if not (s.email_enabled or s.dev_codes):
        raise HTTPException(503, "Máy chủ chưa cấu hình gửi email nên chưa thể tự đặt lại mật khẩu. Hãy liên hệ quản trị viên để được cấp mật khẩu tạm.")
    u = db.scalar(select(User).where(User.email == body.email))
    code = None
    if u and u.is_active:
        code = issue_otp(db, u.email, "reset_password", u.id, quiet=True)
        audit(db, u.id, "forgot_password", request)
        db.commit()
    return {"sent": True, **otp_meta(code)}


@router.post("/reset-password", dependencies=[Depends(auth_limiter)])
def reset_password(body: ResetIn, request: Request, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == body.email))
    if not u or not u.is_active:
        raise HTTPException(400, "Mã đã hết hạn hoặc chưa được gửi. Hãy bấm gửi lại mã.")
    validate_password(body.new_password, email=u.email, phone=u.phone or "")
    check_otp(db, u.email, "reset_password", body.code)
    now = utcnow()
    u.password_hash, u.password_changed_at = hash_password(body.new_password), now
    u.failed_logins, u.locked_until = 0, None
    u.is_verified = True  # đã chứng minh làm chủ email
    apply_admin_list(u)
    n = revoke_sessions(db, u.id)
    audit(db, u.id, "reset_password", request, revoked=n)
    db.commit()
    mailer.send_security_notice(u.email, "Mật khẩu của bạn vừa được đặt lại", "Mọi thiết bị đã bị đăng xuất; hãy đăng nhập lại bằng mật khẩu mới.")
    return {"ok": True}


@router.post("/change-password")
def change_password(body: ChangePasswordIn, request: Request, auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    u = auth.user
    if u.password_hash and not verify_password(body.current_password, u.password_hash):
        raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    validate_password(body.new_password, email=u.email, phone=u.phone or "")
    if u.password_hash and verify_password(body.new_password, u.password_hash):
        raise HTTPException(400, "Mật khẩu mới phải khác mật khẩu hiện tại")
    u.password_hash, u.password_changed_at = hash_password(body.new_password), utcnow()
    n = revoke_sessions(db, u.id, except_sid=auth.session.id)
    audit(db, u.id, "change_password", request, revoked=n)
    db.commit()
    mailer.send_security_notice(u.email, "Mật khẩu của bạn vừa được thay đổi", "Các thiết bị khác đã bị đăng xuất.")
    return {"ok": True, "revoked": n, "user": user_out(u)}


# ------------------------------------------------------------------ hồ sơ
@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.patch("/me")
def update_me(body: ProfileIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.full_name is not None:
        user.full_name = body.full_name.strip()[:120]
    if body.phone is not None:
        phone = normalize_phone(body.phone)
        if phone and db.scalar(select(User.id).where(User.phone == phone, User.id != user.id)):
            raise HTTPException(400, "Số điện thoại đã được dùng cho tài khoản khác")
        user.phone = phone
    if body.mode in ("beginner", "pro"):
        user.mode = body.mode
    if body.risk_per_trade is not None and 0 < body.risk_per_trade <= 0.05:
        user.risk_per_trade = body.risk_per_trade
    if body.avatar is not None:
        if body.avatar == "":
            user.avatar = None
        elif re.match(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$", body.avatar) and len(body.avatar) <= MAX_AVATAR_CHARS:
            user.avatar = body.avatar
        else:
            raise HTTPException(400, "Ảnh đại diện không hợp lệ hoặc quá lớn (tối đa khoảng 300 KB, định dạng PNG/JPEG/WebP)")
    db.commit()
    return user_out(user)


@router.post("/change-email")
def change_email(body: ChangeEmailIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = get_settings()
    if user.password_hash and not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "Mật khẩu không đúng")
    if body.new_email == user.email:
        raise HTTPException(400, "Email mới trùng với email hiện tại")
    if db.scalar(select(User.id).where(User.email == body.new_email)):
        raise HTTPException(400, "Email này đã được dùng cho tài khoản khác")
    if s.verification_required:
        code = issue_otp(db, body.new_email, "change_email", user.id)
        return {"need_verify": True, "email": body.new_email, **otp_meta(code)}
    old = user.email
    user.email, user.is_verified, user.google_sub = body.new_email, False, None
    audit(db, user.id, "change_email", request, old=old)
    db.commit()
    return {"need_verify": False, "user": user_out(user)}


@router.post("/change-email/confirm")
def change_email_confirm(body: ChangeEmailConfirmIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.scalar(select(User.id).where(User.email == body.new_email, User.id != user.id)):
        raise HTTPException(400, "Email này đã được dùng cho tài khoản khác")
    row = check_otp(db, body.new_email, "change_email", body.code)
    if row.user_id != user.id:
        raise HTTPException(400, "Mã không thuộc về tài khoản này")
    old = user.email
    user.email, user.is_verified, user.google_sub = body.new_email, True, None
    apply_admin_list(user)
    audit(db, user.id, "change_email", request, old=old)
    db.commit()
    mailer.send_security_notice(old, "Email đăng nhập của bạn vừa được đổi", f"Email mới: {body.new_email}")
    return {"ok": True, "user": user_out(user)}


@router.post("/me/delete", summary="Xóa tài khoản (dùng POST vì một số proxy bỏ phần thân của yêu cầu DELETE)")
@router.delete("/me")
def delete_me(request: Request, body: DeleteIn | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Xóa tài khoản và toàn bộ dữ liệu cá nhân. Cần mật khẩu; tài khoản chỉ đăng nhập Google thì gõ chữ XOA."""
    body = body or DeleteIn()
    if user.password_hash:
        if not verify_password(body.password, user.password_hash):
            raise HTTPException(400, "Mật khẩu không đúng")
    elif body.confirm.strip().upper() not in ("XOA", "XÓA"):
        raise HTTPException(400, "Hãy gõ XOA để xác nhận xóa tài khoản")
    uid = user.id
    for m in (Watchlist, SavedScreen, AlertEvent, AlertRule, JournalEntry, ChatMessage, AuthSession):
        db.execute(delete(m).where(m.user_id == uid))
    db.execute(delete(OtpCode).where((OtpCode.user_id == uid) | (OtpCode.target == user.email)))
    db.execute(update(BacktestRun).where(BacktestRun.user_id == uid).values(user_id=None))
    for acc in db.scalars(select(PaperAccount).where(PaperAccount.user_id == uid)).all():
        db.execute(delete(PaperOrder).where(PaperOrder.account_id == acc.id))
        db.delete(acc)
    for pf in db.scalars(select(Portfolio).where(Portfolio.user_id == uid)).all():
        db.delete(pf)
    db.delete(user)
    # Nhật ký kiểm toán: giữ loại sự kiện + thời điểm, xóa chi tiết gắn với người dùng (IP, thiết bị, email cũ).
    db.execute(update(AuditLog).where(AuditLog.user_id == uid).values(detail={}))
    db.add(AuditLog(user_id=uid, action="delete_account", detail={}))
    db.commit()
    return {"deleted": True}


# ------------------------------------------------------------------ xác thực hai lớp (TOTP)
@router.post("/2fa/setup")
def two_factor_setup(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.totp_enabled:
        raise HTTPException(400, "Xác thực hai lớp đang bật. Hãy tắt trước khi thiết lập lại.")
    user.totp_secret = totp_new_secret()
    db.commit()
    return {"secret": user.totp_secret, "otpauth_uri": totp_uri(user.totp_secret, user.email)}


@router.post("/2fa/enable")
def two_factor_enable(body: CodeIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.totp_enabled:
        raise HTTPException(400, "Xác thực hai lớp đã bật")
    if not user.totp_secret:
        raise HTTPException(400, "Chưa khởi tạo. Hãy bấm Thiết lập trước.")
    step = totp_verify(user.totp_secret, body.code)
    if not step:
        raise HTTPException(400, "Mã không đúng. Kiểm tra giờ trên điện thoại và thử mã mới nhất.")
    codes = new_backup_codes()
    user.totp_enabled, user.totp_last_step, user.backup_codes = True, step, [backup_code_hash(c) for c in codes]
    audit(db, user.id, "2fa_enable", request)
    db.commit()
    mailer.send_security_notice(user.email, "Xác thực hai lớp đã được bật", "Từ giờ mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng xác thực.")
    return {"ok": True, "backup_codes": codes, "user": user_out(user)}


@router.post("/2fa/backup-codes")
def two_factor_backup_codes(body: CodeIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Tạo lại bộ mã dự phòng (bộ cũ hết hiệu lực). Cần mã TOTP hiện tại."""
    if not user.totp_enabled or not user.totp_secret:
        raise HTTPException(400, "Xác thực hai lớp chưa bật")
    step = totp_verify(user.totp_secret, body.code, user.totp_last_step or 0)
    if not step:
        raise HTTPException(400, "Mã không đúng")
    codes = new_backup_codes()
    user.totp_last_step, user.backup_codes = step, [backup_code_hash(c) for c in codes]
    audit(db, user.id, "2fa_backup_codes", request)
    db.commit()
    return {"backup_codes": codes}


@router.post("/2fa/disable")
def two_factor_disable(body: Disable2faIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.totp_enabled:
        raise HTTPException(400, "Xác thực hai lớp chưa bật")
    if user.password_hash and not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "Mật khẩu không đúng")
    if not _second_factor_ok(user, body.code):
        raise HTTPException(400, "Mã xác thực không đúng")
    user.totp_enabled, user.totp_secret, user.totp_last_step, user.backup_codes = False, None, 0, None
    audit(db, user.id, "2fa_disable", request)
    db.commit()
    mailer.send_security_notice(user.email, "Xác thực hai lớp đã bị tắt", "Tài khoản hiện chỉ được bảo vệ bằng mật khẩu.")
    return {"ok": True, "user": user_out(user)}


# ------------------------------------------------------------------ liên kết Google
@router.post("/google/link")
def google_link(body: GoogleIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    data = verify_google_credential(body.credential)
    sub = str(data["sub"])
    other = db.scalar(select(User).where(User.google_sub == sub))
    if other and other.id != user.id:
        raise HTTPException(400, "Tài khoản Google này đã liên kết với một tài khoản khác")
    user.google_sub = sub
    if str(data["email"]).strip().lower() == user.email:
        user.is_verified = True
        apply_admin_list(user)
    audit(db, user.id, "google_link", request)
    db.commit()
    return {"ok": True, "user": user_out(user)}


@router.post("/google/unlink")
def google_unlink(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.password_hash:
        raise HTTPException(400, "Hãy đặt mật khẩu trước khi hủy liên kết Google, nếu không bạn sẽ không đăng nhập được.")
    user.google_sub = None
    audit(db, user.id, "google_unlink", request)
    db.commit()
    return {"ok": True, "user": user_out(user)}

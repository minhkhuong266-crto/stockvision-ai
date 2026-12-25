"""Nghiệp vụ tài khoản: phiên đăng nhập (refresh token xoay vòng), mã OTP qua email, đăng nhập Google, nhật ký kiểm toán."""
from __future__ import annotations

import hmac
import logging
import secrets
import uuid
from datetime import datetime, timedelta

import jwt
from fastapi import HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AuditLog, AuthSession, OtpCode, PaperAccount, User
from ..security import client_ip, create_access_token, device_label, keyed_hash, new_refresh_secret, sha256
from . import mailer

log = logging.getLogger("stockvision.accounts")

# Mạng di động hay rớt: nếu máy khách chưa nhận được token mới và gửi lại token cũ trong khoảng này thì vẫn chấp nhận.
REFRESH_GRACE_SECONDS = 60


def utcnow() -> datetime:
    return datetime.utcnow()


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


def user_out(u: User) -> dict:
    return {
        "id": u.id, "email": u.email, "phone": u.phone, "full_name": u.full_name, "role": u.role, "mode": u.mode,
        "risk_per_trade": u.risk_per_trade, "is_verified": bool(u.is_verified), "avatar": u.avatar, "plan": u.plan or "free",
        "plan_expires_at": _iso(u.plan_expires_at), "totp_enabled": bool(u.totp_enabled), "has_password": bool(u.password_hash),
        "google_linked": bool(u.google_sub), "created_at": _iso(u.created_at), "last_login_at": _iso(u.last_login_at),
    }


def audit(db: Session, user_id: int | None, action: str, request: Request | None = None, **detail) -> None:
    if request is not None:
        detail = {**detail, "ip": client_ip(request), "device": device_label(request.headers.get("user-agent", ""))}
    db.add(AuditLog(user_id=user_id, action=action, detail=detail))


def apply_admin_list(u: User) -> None:
    """Email nằm trong ADMIN_EMAILS và ĐÃ xác thực (OTP hoặc Google) thì được cấp quyền quản trị."""
    if u.is_verified and u.role != "admin" and u.email.lower() in get_settings().admin_email_set:
        u.role = "admin"


def ensure_paper_account(db: Session, u: User) -> None:
    if not db.scalar(select(PaperAccount.id).where(PaperAccount.user_id == u.id)):
        db.add(PaperAccount(user_id=u.id))


# ------------------------------------------------------------------ phiên đăng nhập
def _token_response(user: User, sess: AuthSession, secret: str) -> dict:
    access, ttl = create_access_token(user, sess.id)
    return {"access_token": access, "token": access, "token_type": "bearer", "expires_in": ttl,
            "refresh_token": f"{sess.id}.{secret}", "session_id": sess.id, "user": user_out(user)}


def create_session(db: Session, user: User, request: Request, *, remember: bool = True, client: str = "web", method: str = "password") -> dict:
    s = get_settings()
    now = utcnow()
    client = "pwa" if client == "pwa" else "web"
    secret = new_refresh_secret()
    ua = (request.headers.get("user-agent") or "")[:300]
    sess = AuthSession(
        id=str(uuid.uuid4()), user_id=user.id, refresh_hash=sha256(secret), created_at=now, last_used_at=now,
        expires_at=now + timedelta(days=s.refresh_token_days if remember else s.refresh_token_days_short),
        remember=remember, user_agent=ua, ip=client_ip(request), device=device_label(ua, client), client=client, method=method,
    )
    db.add(sess)
    user.last_login_at = now
    user.failed_logins = 0
    user.locked_until = None
    audit(db, user.id, "login", request, method=method)
    db.commit()
    return _token_response(user, sess, secret)


def rotate_session(db: Session, refresh_token: str, request: Request) -> dict:
    """Đổi refresh token lấy cặp token mới. Token cũ dùng lại sau thời gian ân hạn bị coi là lộ -> thu hồi cả phiên."""
    bad = HTTPException(401, "Phiên đăng nhập đã hết hạn, hãy đăng nhập lại")
    try:
        sid, secret = refresh_token.split(".", 1)
    except (ValueError, AttributeError):
        raise bad
    s = get_settings()
    now = utcnow()
    sess = db.get(AuthSession, sid)
    if not sess or sess.revoked_at is not None or sess.expires_at < now:
        raise bad
    h = sha256(secret)
    if not hmac.compare_digest(h, sess.refresh_hash):
        is_prev = bool(sess.prev_refresh_hash) and hmac.compare_digest(h, sess.prev_refresh_hash)
        in_grace = bool(sess.rotated_at) and (now - sess.rotated_at).total_seconds() <= REFRESH_GRACE_SECONDS
        if not (is_prev and in_grace):
            if is_prev:  # token đã xoay vòng bị dùng lại muộn -> nghi bị sao chép
                sess.revoked_at = now
                audit(db, sess.user_id, "refresh_reuse", request, session=sid)
                db.commit()
            raise bad
    user = db.get(User, sess.user_id)
    if not user or not user.is_active:
        raise bad
    new_secret = new_refresh_secret()
    sess.prev_refresh_hash = h
    sess.refresh_hash = sha256(new_secret)
    sess.rotated_at = now
    sess.last_used_at = now
    sess.expires_at = now + timedelta(days=s.refresh_token_days if sess.remember else s.refresh_token_days_short)  # gia hạn trượt
    sess.ip = client_ip(request)
    db.commit()
    return _token_response(user, sess, new_secret)


def revoke_sessions(db: Session, user_id: int, except_sid: str | None = None) -> int:
    q = update(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
    if except_sid:
        q = q.where(AuthSession.id != except_sid)
    return db.execute(q.values(revoked_at=utcnow())).rowcount or 0


def session_out(sess: AuthSession, current_sid: str | None = None) -> dict:
    return {"id": sess.id, "device": sess.device or "Thiết bị khác", "client": sess.client, "method": sess.method, "ip": sess.ip,
            "created_at": _iso(sess.created_at), "last_used_at": _iso(sess.last_used_at), "expires_at": _iso(sess.expires_at),
            "current": sess.id == current_sid}


# ------------------------------------------------------------------ OTP qua email
def issue_otp(db: Session, target: str, purpose: str, user_id: int | None = None, quiet: bool = False) -> str | None:
    """Tạo và gửi mã 6 số. Trong thời gian chờ gửi lại: `quiet=True` trả None, ngược lại báo lỗi 429."""
    s = get_settings()
    now = utcnow()
    last = db.scalar(select(OtpCode).where(OtpCode.target == target, OtpCode.purpose == purpose).order_by(OtpCode.id.desc()))
    if last and last.consumed_at is None and (now - last.created_at).total_seconds() < s.otp_resend_seconds:
        if quiet:
            return None
        wait = int(s.otp_resend_seconds - (now - last.created_at).total_seconds()) + 1
        raise HTTPException(429, f"Mã vừa được gửi. Vui lòng chờ {wait} giây để gửi lại.")
    db.execute(update(OtpCode).where(OtpCode.target == target, OtpCode.purpose == purpose, OtpCode.consumed_at.is_(None)).values(consumed_at=now))
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(OtpCode(target=target, purpose=purpose, code_hash=keyed_hash(purpose, target, code), user_id=user_id,
                   created_at=now, expires_at=now + timedelta(minutes=s.otp_ttl_minutes)))
    db.commit()
    mailer.send_otp(target, code, purpose, s.otp_ttl_minutes)
    return code


def otp_meta(code: str | None) -> dict:
    """Thông tin kèm phản hồi sau khi gửi mã. `dev_code` chỉ có ở môi trường phát triển chưa cấu hình SMTP."""
    s = get_settings()
    out: dict = {"expires_in": s.otp_ttl_minutes * 60, "resend_after": s.otp_resend_seconds, "email_sent": s.email_enabled}
    if code and s.dev_codes:
        out["dev_code"] = code
    return out


def check_otp(db: Session, target: str, purpose: str, code: str) -> OtpCode:
    s = get_settings()
    now = utcnow()
    row = db.scalar(select(OtpCode).where(OtpCode.target == target, OtpCode.purpose == purpose, OtpCode.consumed_at.is_(None)).order_by(OtpCode.id.desc()))
    if not row or row.expires_at < now:
        raise HTTPException(400, "Mã đã hết hạn hoặc chưa được gửi. Hãy bấm gửi lại mã.")
    if row.attempts >= s.otp_max_attempts:
        raise HTTPException(400, "Bạn đã nhập sai quá số lần cho phép. Hãy bấm gửi lại mã.")
    if not hmac.compare_digest(row.code_hash, keyed_hash(purpose, target, (code or "").strip())):
        row.attempts += 1
        db.commit()
        left = s.otp_max_attempts - row.attempts
        raise HTTPException(400, f"Mã không đúng. Còn {left} lần thử." if left > 0 else "Mã không đúng. Hãy bấm gửi lại mã.")
    row.consumed_at = now
    return row


# ------------------------------------------------------------------ Google
_jwk_client: jwt.PyJWKClient | None = None


def verify_google_credential(credential: str) -> dict:
    """Xác minh ID token do Google Identity Services cấp (chữ ký RS256, đúng Client ID, email đã xác thực)."""
    global _jwk_client
    s = get_settings()
    if not s.google_enabled:
        raise HTTPException(503, "Máy chủ chưa cấu hình đăng nhập Google (GOOGLE_CLIENT_ID)")
    try:
        if _jwk_client is None:
            _jwk_client = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", cache_keys=True, lifespan=3600)
        key = _jwk_client.get_signing_key_from_jwt(credential)
        data = jwt.decode(credential, key.key, algorithms=["RS256"], audience=s.google_client_id.strip(),
                          issuer=["https://accounts.google.com", "accounts.google.com"])
    except jwt.exceptions.PyJWKClientConnectionError as exc:
        log.error("Không lấy được khóa công khai của Google: %s", exc)
        raise HTTPException(503, "Không kết nối được Google để xác minh, thử lại sau")
    except jwt.PyJWTError:
        raise HTTPException(401, "Không xác minh được tài khoản Google")
    if not data.get("sub") or not data.get("email") or not data.get("email_verified"):
        raise HTTPException(401, "Tài khoản Google chưa xác thực email")
    return data


def google_find_or_create(db: Session, data: dict) -> tuple[User, bool]:
    """Tìm theo google_sub, rồi theo email (liên kết), cuối cùng tạo mới. Trả (user, created)."""
    sub, email = str(data["sub"]), str(data["email"]).strip().lower()
    u = db.scalar(select(User).where(User.google_sub == sub))
    if u:
        return u, False
    u = db.scalar(select(User).where(User.email == email))
    if u:
        if not u.is_verified and u.last_login_at is None:
            u.password_hash = ""  # mật khẩu do người khác đặt khi email chưa xác thực thì không được giữ
        u.google_sub = sub
        u.is_verified = True
        return u, False
    u = User(email=email, full_name=str(data.get("name") or "")[:120], password_hash="", google_sub=sub, is_verified=True,
             avatar=(str(data["picture"]) if str(data.get("picture") or "").startswith("https://") else None), accepted_terms_at=utcnow())
    db.add(u)
    db.flush()
    ensure_paper_account(db, u)
    return u, True

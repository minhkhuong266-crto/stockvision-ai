"""Xác thực: băm mật khẩu PBKDF2, JWT truy cập gắn với phiên, TOTP (2FA), chính sách mật khẩu, phân quyền, giới hạn tần suất."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import struct
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import quote

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import AuthSession, User

oauth2 = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


# ------------------------------------------------------------------ mật khẩu
def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, 200_000)
    return f"pbkdf2$200000${salt.hex()}${dk.hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        _, iters, salt, dk = stored.split("$")
        new = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(iters))
        return hmac.compare_digest(new.hex(), dk)
    except Exception:
        return False


COMMON_PASSWORDS = {
    "12345678", "123456789", "1234567890", "11111111", "00000000", "password", "password1", "password123", "matkhau123",
    "qwerty123", "abc12345", "abcd1234", "a1234567", "1q2w3e4r", "iloveyou1", "admin123", "12345678a", "1234abcd",
}


def validate_password(pw: str, *, email: str = "", phone: str = "") -> None:
    """Chính sách mật khẩu: 8–128 ký tự, có cả chữ và số, không trùng email/số điện thoại, không nằm trong danh sách phổ biến."""
    if len(pw) < 8:
        raise HTTPException(400, "Mật khẩu tối thiểu 8 ký tự")
    if len(pw) > 128:
        raise HTTPException(400, "Mật khẩu tối đa 128 ký tự")
    if not re.search(r"[^\W\d_]", pw) or not re.search(r"\d", pw):
        raise HTTPException(400, "Mật khẩu cần có cả chữ và số")
    low = pw.lower()
    if low in COMMON_PASSWORDS:
        raise HTTPException(400, "Mật khẩu quá phổ biến, hãy chọn mật khẩu khác")
    if email and low in (email.lower(), email.split("@")[0].lower()):
        raise HTTPException(400, "Mật khẩu không được trùng với email")
    if phone and low == phone:
        raise HTTPException(400, "Mật khẩu không được trùng với số điện thoại")


def normalize_phone(v: str | None) -> str | None:
    """Chuẩn hóa số di động Việt Nam về dạng 0xxxxxxxxx. Chuỗi rỗng -> None."""
    if v is None or not str(v).strip():
        return None
    d = re.sub(r"[\s.\-()]", "", str(v).strip())
    if d.startswith("+84"):
        d = "0" + d[3:]
    elif d.startswith("84") and len(d) == 11:
        d = "0" + d[2:]
    if not re.fullmatch(r"0[35789]\d{8}", d):
        raise HTTPException(400, "Số điện thoại không hợp lệ (ví dụ 0912345678)")
    return d


# ------------------------------------------------------------------ token
def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def keyed_hash(*parts: str) -> str:
    """HMAC-SHA256 theo khóa máy chủ: dùng để băm mã OTP (không tra ngược được nếu lộ CSDL)."""
    return hmac.new(get_settings().jwt_secret.encode(), ":".join(parts).encode(), hashlib.sha256).hexdigest()


def create_access_token(user: User, sid: str) -> tuple[str, int]:
    s = get_settings()
    ttl = s.access_token_minutes * 60
    payload = {"sub": str(user.id), "sid": sid, "role": user.role, "typ": "access", "exp": datetime.utcnow() + timedelta(seconds=ttl)}
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256"), ttl


def create_challenge(user_id: int, purpose: str, minutes: int = 5, **extra) -> str:
    payload = {"sub": str(user_id), "typ": purpose, "exp": datetime.utcnow() + timedelta(minutes=minutes), **extra}
    return jwt.encode(payload, get_settings().jwt_secret, algorithm="HS256")


def read_challenge(token: str, purpose: str) -> dict:
    try:
        data = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Phiên xác thực đã hết hạn, hãy đăng nhập lại")
    if data.get("typ") != purpose:
        raise HTTPException(401, "Phiên xác thực không hợp lệ")
    return data


def new_refresh_secret() -> str:
    return secrets.token_urlsafe(48)


# ------------------------------------------------------------------ phiên hiện tại
@dataclass
class Auth:
    user: User
    session: AuthSession


def _resolve(token: str | None, db: Session) -> Auth:
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Cần đăng nhập")
    try:
        data = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Phiên đăng nhập không hợp lệ hoặc đã hết hạn")
    if data.get("typ") != "access" or not data.get("sid"):
        raise HTTPException(status_code=401, detail="Phiên đăng nhập không hợp lệ, hãy đăng nhập lại")
    now = datetime.utcnow()
    sess = db.get(AuthSession, data["sid"])
    if not sess or sess.revoked_at is not None or sess.expires_at < now or str(sess.user_id) != str(data.get("sub")):
        raise HTTPException(status_code=401, detail="Phiên đăng nhập đã hết hạn hoặc bị đăng xuất từ xa")
    user = db.get(User, sess.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Tài khoản không tồn tại hoặc đã bị khóa")
    if (now - sess.last_used_at).total_seconds() > 300:  # tránh ghi CSDL ở mọi yêu cầu
        sess.last_used_at = now
        db.commit()
    return Auth(user=user, session=sess)


def get_auth(token: str | None = Depends(oauth2), db: Session = Depends(get_db)) -> Auth:
    return _resolve(token, db)


def get_current_user(auth: Auth = Depends(get_auth)) -> User:
    return auth.user


def get_optional_user(token: str | None = Depends(oauth2), db: Session = Depends(get_db)) -> User | None:
    if not token:
        return None
    try:
        return _resolve(token, db).user
    except HTTPException:
        return None


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên")
    return user


# ------------------------------------------------------------------ thông tin thiết bị
def client_ip(request: Request) -> str:
    if get_settings().trust_proxy:
        # Cloudflare (đường hầm cloudflared, Render) luôn ghi đè CF-Connecting-IP bằng IP thật của người dùng;
        # X-Forwarded-For thì máy khách tự chèn được phần đầu, nên ưu tiên header của Cloudflare khi có.
        cf = request.headers.get("cf-connecting-ip", "").strip()
        if cf:
            return cf[:64]
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            return fwd.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "anon")[:64]


def device_label(ua: str, client: str = "web") -> str:
    u = ua or ""
    if "iPhone" in u:
        dev = "iPhone"
    elif "iPad" in u:
        dev = "iPad"
    elif "Android" in u:
        dev = "Android"
    elif "Windows" in u:
        dev = "Windows"
    elif "Macintosh" in u or "Mac OS X" in u:
        dev = "Mac"
    elif "Linux" in u:
        dev = "Linux"
    else:
        dev = "Thiết bị khác"
    if "Edg/" in u or "EdgiOS" in u:
        br = "Edge"
    elif "CriOS" in u or "Chrome/" in u:
        br = "Chrome"
    elif "FxiOS" in u or "Firefox/" in u:
        br = "Firefox"
    elif "Safari/" in u:
        br = "Safari"
    else:
        br = ""
    label = f"{dev} · {br}" if br else dev
    return f"{label} (ứng dụng đã cài)" if client == "pwa" else label


# ------------------------------------------------------------------ TOTP (RFC 6238, SHA-1, 6 số, bước 30 giây)
def totp_new_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode().rstrip("=")


def _totp_at(secret: str, step: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    h = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return f"{(struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def totp_now(secret: str, at: float | None = None) -> str:
    return _totp_at(secret, int((at if at is not None else time.time()) // 30))


def totp_verify(secret: str, code: str, last_step: int = 0, window: int = 1) -> int | None:
    """Trả về bước thời gian khớp (để lưu chống dùng lại) hoặc None. Chấp nhận lệch ±1 bước (30 giây)."""
    code = re.sub(r"\s", "", code or "")
    if not re.fullmatch(r"\d{6}", code):
        return None
    cur = int(time.time() // 30)
    for step in range(cur - window, cur + window + 1):
        if step > last_step and hmac.compare_digest(_totp_at(secret, step), code):
            return step
    return None


def totp_uri(secret: str, account: str, issuer: str = "StockVision AI") -> str:
    return f"otpauth://totp/{quote(issuer)}:{quote(account)}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


_BACKUP_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # bỏ ký tự dễ nhầm (i, l, o, 0, 1)


def new_backup_codes(n: int = 8) -> list[str]:
    return ["-".join("".join(secrets.choice(_BACKUP_ALPHABET) for _ in range(5)) for _ in range(2)) for _ in range(n)]


def backup_code_hash(code: str) -> str:
    return sha256(re.sub(r"[\s\-]", "", (code or "").lower()))


# ------------------------------------------------------------------ giới hạn tần suất
class RateLimiter:
    """Cửa sổ trượt theo IP, lưu trong bộ nhớ tiến trình (đủ cho một máy chủ; nhiều máy chủ cần Redis)."""

    def __init__(self, limit: int | None = 600, window: int = 60, setting: str | None = None, message: str = "Quá nhiều yêu cầu, thử lại sau"):
        self.limit, self.window, self.setting, self.message = limit, window, setting, message
        self.hits: dict[str, deque] = defaultdict(deque)

    async def __call__(self, request: Request):
        limit = getattr(get_settings(), self.setting) if self.setting else self.limit
        key = client_ip(request)
        now = time.time()
        if len(self.hits) > 20_000:  # dọn khóa cũ để không phình bộ nhớ
            for k in [k for k, q in self.hits.items() if not q or q[-1] < now - self.window]:
                self.hits.pop(k, None)
        q = self.hits[key]
        while q and q[0] < now - self.window:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=429, detail=self.message)
        q.append(now)


rate_limiter = RateLimiter()
auth_limiter = RateLimiter(setting="auth_rate_per_minute", message="Bạn thao tác quá nhanh, vui lòng thử lại sau một phút")

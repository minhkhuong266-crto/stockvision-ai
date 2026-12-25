"""Kiểm thử hệ thống tài khoản: đăng ký + OTP, đăng nhập email/SĐT, phiên và refresh token, khóa đăng nhập,
quên/đổi mật khẩu, 2FA (TOTP + mã dự phòng), đổi email, hồ sơ, quản trị, nâng cấp lược đồ."""
from __future__ import annotations

import time

import pytest

PW = "MatKhau123!"


def _h(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def _register(client, email, password=PW, **extra):
    return client.post("/api/auth/register", json={"email": email, "password": password, "full_name": "Người thử", "accept_terms": True, **extra})


def _signup(client, email, password=PW, **extra) -> dict:
    r = _register(client, email, password, **extra)
    assert r.status_code == 200, r.text
    r = client.post("/api/auth/verify-email", json={"email": email, "code": r.json()["dev_code"]})
    assert r.status_code == 200, r.text
    return r.json()


def _login(http, identifier, password=PW, **extra):
    return http.post("/api/auth/login", json={"identifier": identifier, "password": password, **extra})


def test_config_public(client):
    c = client.get("/api/auth/config").json()
    assert c["verification_required"] is True and c["dev_codes"] is True and c["email_enabled"] is False
    assert c["google_client_id"] is None and c["test_accounts"] is True and c["registration_open"] is True


def test_registration_can_be_closed(client, monkeypatch):
    """ALLOW_REGISTRATION=false: không ai tạo được tài khoản mới (kể cả qua Google); tài khoản đã có vẫn dùng bình thường."""
    from app.config import get_settings
    from app.routers import auth as auth_router

    existing = "cu-truoc-khi-dong@example.com"
    _signup(client, existing)
    monkeypatch.setattr(auth_router, "verify_google_credential", lambda cred: {"sub": "g-" + cred, "email": cred + "@example.com", "name": "G"})
    monkeypatch.setattr(get_settings(), "allow_registration", False)
    assert client.get("/api/auth/config").json()["registration_open"] is False
    r = _register(client, "moi-sau-khi-dong@example.com")
    assert r.status_code == 403 and "đóng đăng ký" in r.json()["detail"]
    assert _login(client, "moi-sau-khi-dong@example.com").status_code == 401
    assert _login(client, existing).status_code == 200
    assert client.post("/api/auth/google", json={"credential": "nguoi-la"}).status_code == 403
    assert client.post("/api/auth/google", json={"credential": "cu-truoc-khi-dong"}).status_code == 200   # Google của tài khoản đã có
    monkeypatch.setattr(get_settings(), "allow_registration", True)
    assert _register(client, "nguoi-la@example.com").status_code == 200   # lần Google bị từ chối không để lại tài khoản giữ chỗ


def test_register_validation(client):
    assert client.post("/api/auth/register", json={"email": "a1@example.com", "password": PW}).status_code == 400  # chưa đồng ý điều khoản
    for bad in ("ngan1", "khongcoso", "12345678", "password123"):
        assert _register(client, "a1@example.com", bad).status_code == 400, bad
    assert _register(client, "a1@example.com", "a1@example.com").status_code == 400  # mật khẩu trùng email
    assert _register(client, "a1@example.com", phone="12345").status_code == 400
    assert client.get("/api/auth/me").status_code == 401


def test_register_verify_and_login(client):
    email = "dangky@example.com"
    r = _register(client, email, phone="+84 912 345 678")
    assert r.status_code == 200 and r.json()["need_verify"] is True
    code = r.json()["dev_code"]
    assert len(code) == 6 and code.isdigit()

    # chưa xác thực -> đăng nhập bị chặn với mã lỗi máy đọc được
    r = _login(client, email)
    assert r.status_code == 403 and r.json()["detail"]["code"] == "need_verify" and r.json()["detail"]["email"] == email
    # gửi lại trong thời gian chờ -> 429
    assert client.post("/api/auth/resend-code", json={"email": email}).status_code == 429
    # email không tồn tại vẫn trả cùng dạng phản hồi (không lộ tài khoản)
    r = client.post("/api/auth/resend-code", json={"email": "khong-co@example.com"})
    assert r.status_code == 200 and "dev_code" not in r.json()

    wrong = "000000" if code != "000000" else "111111"
    r = client.post("/api/auth/verify-email", json={"email": email, "code": wrong})
    assert r.status_code == 400 and "Còn 4 lần" in r.json()["detail"]
    r = client.post("/api/auth/verify-email", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["token"] == t["access_token"] and t["refresh_token"].count(".") == 1 and t["user"]["is_verified"] is True
    assert t["user"]["phone"] == "0912345678"
    assert client.post("/api/auth/verify-email", json={"email": email, "code": code}).status_code == 400  # mã chỉ dùng một lần

    # đăng nhập bằng số điện thoại (nhiều cách viết) và bằng email không phân biệt hoa thường
    for ident in ("0912345678", "+84912345678", "0912 345 678", "DangKy@Example.com"):
        r = _login(client, ident)
        assert r.status_code == 200 and r.json()["user"]["email"] == email, ident
    assert _login(client, "0912345678", "sai-mat-khau").status_code == 401
    assert _register(client, "khac@example.com", phone="0912345678").status_code == 400  # trùng số điện thoại
    assert _register(client, email).status_code == 400  # email đã xác thực


def test_unverified_email_can_be_reclaimed(client):
    """Email bị người khác "giữ chỗ" (đăng ký nhưng không xác thực được) vẫn đăng ký lại được bằng mật khẩu của chủ thật."""
    email = "giucho@example.com"
    assert _register(client, email, "KeXau12345").status_code == 200
    r = _register(client, email, "ChuThat12345")
    assert r.status_code == 200 and r.json()["need_verify"] is True
    # mã cũ còn hiệu lực (đang trong thời gian chờ gửi lại) nên không có dev_code mới; xác thực rồi đăng nhập bằng mật khẩu mới
    from app.database import SessionLocal
    from app.services.accounts import issue_otp
    from app.models import OtpCode
    from sqlalchemy import delete
    db = SessionLocal()
    db.execute(delete(OtpCode).where(OtpCode.target == email))
    db.commit()
    code = issue_otp(db, email, "verify_email")
    db.close()
    assert client.post("/api/auth/verify-email", json={"email": email, "code": code}).status_code == 200
    assert _login(client, email, "KeXau12345").status_code == 401
    assert _login(client, email, "ChuThat12345").status_code == 200


def test_refresh_rotation_and_reuse(client, monkeypatch):
    t1 = _signup(client, "refresh@example.com")
    r = client.post("/api/auth/refresh", json={"refresh_token": t1["refresh_token"]})
    assert r.status_code == 200, r.text
    t2 = r.json()
    assert t2["refresh_token"] != t1["refresh_token"] and t2["session_id"] == t1["session_id"]
    assert client.get("/api/auth/me", headers=_h(t2)).status_code == 200
    # trong thời gian ân hạn (mạng rớt, máy khách gửi lại token cũ) vẫn được chấp nhận
    r = client.post("/api/auth/refresh", json={"refresh_token": t1["refresh_token"]})
    assert r.status_code == 200
    t3 = r.json()
    # hết ân hạn: token đã xoay vòng bị dùng lại -> thu hồi cả phiên
    monkeypatch.setattr("app.services.accounts.REFRESH_GRACE_SECONDS", -1)
    r = client.post("/api/auth/refresh", json={"refresh_token": t1["refresh_token"]})
    assert r.status_code == 401
    assert client.get("/api/auth/me", headers=_h(t3)).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": t3["refresh_token"]}).status_code == 401
    for bad in ("khong-hop-le", "a.b", ""):
        assert client.post("/api/auth/refresh", json={"refresh_token": bad}).status_code == 401


def test_sessions_and_logout(client):
    email = "phien@example.com"
    a = _signup(client, email)
    b = _login(client, email, client="pwa").json()
    c = _login(client, email, remember=False).json()
    rows = client.get("/api/auth/sessions", headers=_h(a)).json()["sessions"]
    assert len(rows) == 3 and sum(1 for s in rows if s["current"]) == 1
    assert any("ứng dụng đã cài" in s["device"] for s in rows)
    # không xem/thu hồi được phiên của người khác
    other = _signup(client, "phien2@example.com")
    assert client.delete(f"/api/auth/sessions/{a['session_id']}", headers=_h(other)).status_code == 404
    # thu hồi một thiết bị
    assert client.delete(f"/api/auth/sessions/{b['session_id']}", headers=_h(a)).status_code == 200
    assert client.get("/api/auth/me", headers=_h(b)).status_code == 401
    # đăng xuất các thiết bị khác, giữ thiết bị hiện tại
    r = client.post("/api/auth/logout-all", headers=_h(a), json={"keep_current": True})
    assert r.status_code == 200 and r.json()["revoked"] == 1
    assert client.get("/api/auth/me", headers=_h(c)).status_code == 401
    assert client.get("/api/auth/me", headers=_h(a)).status_code == 200
    # đăng xuất thiết bị hiện tại
    assert client.post("/api/auth/logout", headers=_h(a), json={"refresh_token": a["refresh_token"]}).status_code == 200
    assert client.get("/api/auth/me", headers=_h(a)).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": a["refresh_token"]}).status_code == 401


def test_legacy_token_rejected(client):
    """Token kiểu cũ (không gắn phiên) hoặc ký bằng khóa khác không còn dùng được."""
    import jwt
    from datetime import datetime, timedelta
    exp = datetime.utcnow() + timedelta(hours=1)
    old = jwt.encode({"sub": "1", "email": "admin@stockvision.local", "role": "admin", "exp": exp}, "khoa-kiem-thu-dai-hon-32-ky-tu-cho-hs256", algorithm="HS256")
    forged = jwt.encode({"sub": "1", "sid": "x", "typ": "access", "role": "admin", "exp": exp}, "khoa-khac", algorithm="HS256")
    for tok in (old, forged, "rac"):
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401
        assert client.get("/api/admin/overview", headers={"Authorization": f"Bearer {tok}"}).status_code == 401


def test_lockout_forgot_and_reset(client):
    email = "khoa@example.com"
    t = _signup(client, email)
    for _ in range(5):
        assert _login(client, email, "Sai12345678").status_code == 401
    r = _login(client, email)  # đúng mật khẩu nhưng đang bị khóa
    assert r.status_code == 429 and "tạm khóa" in r.json()["detail"]

    assert client.post("/api/auth/forgot-password", json={"email": "khong-co@example.com"}).json() == {
        "sent": True, "expires_in": 600, "resend_after": 60, "email_sent": False}
    r = client.post("/api/auth/forgot-password", json={"email": email})
    code = r.json()["dev_code"]
    assert client.post("/api/auth/reset-password", json={"email": email, "code": code, "new_password": "yeu"}).status_code == 400
    assert client.post("/api/auth/reset-password", json={"email": email, "code": "abcdef", "new_password": "MatKhauMoi456"}).status_code == 400
    r = client.post("/api/auth/reset-password", json={"email": email, "code": code, "new_password": "MatKhauMoi456"})
    assert r.status_code == 200, r.text
    assert client.get("/api/auth/me", headers=_h(t)).status_code == 401  # mọi phiên cũ bị đăng xuất
    assert _login(client, email).status_code == 401
    assert _login(client, email, "MatKhauMoi456").status_code == 200  # hết khóa


def test_change_password(client):
    email = "doimk@example.com"
    a = _signup(client, email)
    b = _login(client, email).json()
    assert client.post("/api/auth/change-password", headers=_h(a), json={"current_password": "sai", "new_password": "MatKhauMoi456"}).status_code == 400
    assert client.post("/api/auth/change-password", headers=_h(a), json={"current_password": PW, "new_password": PW}).status_code == 400
    r = client.post("/api/auth/change-password", headers=_h(a), json={"current_password": PW, "new_password": "MatKhauMoi456"})
    assert r.status_code == 200 and r.json()["revoked"] == 1
    assert client.get("/api/auth/me", headers=_h(a)).status_code == 200   # thiết bị đang dùng giữ nguyên
    assert client.get("/api/auth/me", headers=_h(b)).status_code == 401   # thiết bị khác bị đăng xuất
    assert _login(client, email).status_code == 401 and _login(client, email, "MatKhauMoi456").status_code == 200


def test_two_factor(client):
    from app.security import totp_now
    email = "hailop@example.com"
    a = _signup(client, email)
    r = client.post("/api/auth/2fa/setup", headers=_h(a))
    secret = r.json()["secret"]
    assert r.json()["otpauth_uri"].startswith("otpauth://totp/StockVision%20AI:hailop%40example.com?secret=" + secret)
    assert client.post("/api/auth/2fa/enable", headers=_h(a), json={"code": "000000"}).status_code == 400
    t0 = time.time()
    used = totp_now(secret, t0)  # giữ lại đúng mã đã dùng: tính lại theo đồng hồ sẽ ra mã khác nếu vừa qua mốc 30 giây
    r = client.post("/api/auth/2fa/enable", headers=_h(a), json={"code": used})
    assert r.status_code == 200, r.text
    backup = r.json()["backup_codes"]
    assert len(backup) == 8 and len(set(backup)) == 8 and r.json()["user"]["totp_enabled"] is True

    r = _login(client, email)
    assert r.status_code == 200 and r.json()["need_2fa"] is True and "access_token" not in r.json()
    ch = r.json()["challenge"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {ch}"}).status_code == 401  # challenge không phải token truy cập
    assert client.post("/api/auth/2fa/login", json={"challenge": ch, "code": "123456"}).status_code == 401
    # mã vừa dùng để bật không dùng lại được (chống phát lại); mã của bước kế tiếp thì được
    assert client.post("/api/auth/2fa/login", json={"challenge": ch, "code": used}).status_code == 401
    r = client.post("/api/auth/2fa/login", json={"challenge": ch, "code": totp_now(secret, t0 + 30)})
    assert r.status_code == 200 and r.json()["user"]["email"] == email
    # mã dự phòng: dùng một lần
    ch = _login(client, email).json()["challenge"]
    assert client.post("/api/auth/2fa/login", json={"challenge": ch, "code": backup[0].upper()}).status_code == 200
    assert client.post("/api/auth/2fa/login", json={"challenge": ch, "code": backup[0]}).status_code == 401
    assert client.post("/api/auth/2fa/login", json={"challenge": "rac", "code": backup[1]}).status_code == 401
    # tắt 2FA cần mật khẩu + mã
    assert client.post("/api/auth/2fa/disable", headers=_h(a), json={"password": "sai", "code": backup[1]}).status_code == 400
    r = client.post("/api/auth/2fa/disable", headers=_h(a), json={"password": PW, "code": backup[1]})
    assert r.status_code == 200 and r.json()["user"]["totp_enabled"] is False
    assert "access_token" in _login(client, email).json()


def test_change_email_and_profile(client):
    a = _signup(client, "cu@example.com")
    _signup(client, "datontai@example.com")
    assert client.post("/api/auth/change-email", headers=_h(a), json={"new_email": "moi@example.com", "password": "sai"}).status_code == 400
    assert client.post("/api/auth/change-email", headers=_h(a), json={"new_email": "datontai@example.com", "password": PW}).status_code == 400
    r = client.post("/api/auth/change-email", headers=_h(a), json={"new_email": "Moi@Example.com", "password": PW})
    assert r.status_code == 200 and r.json()["need_verify"] is True
    code = r.json()["dev_code"]
    assert client.post("/api/auth/change-email/confirm", headers=_h(a), json={"new_email": "moi@example.com", "code": "999999" if code != "999999" else "000000"}).status_code == 400
    r = client.post("/api/auth/change-email/confirm", headers=_h(a), json={"new_email": "moi@example.com", "code": code})
    assert r.status_code == 200 and r.json()["user"]["email"] == "moi@example.com"
    assert _login(client, "cu@example.com").status_code == 401 and _login(client, "moi@example.com").status_code == 200

    r = client.patch("/api/auth/me", headers=_h(a), json={"full_name": "  Tên Mới  ", "phone": "84 987 654 321", "mode": "pro", "risk_per_trade": 0.02})
    assert r.status_code == 200 and r.json()["full_name"] == "Tên Mới" and r.json()["phone"] == "0987654321" and r.json()["mode"] == "pro"
    assert client.patch("/api/auth/me", headers=_h(a), json={"phone": ""}).json()["phone"] is None
    assert client.patch("/api/auth/me", headers=_h(a), json={"avatar": "javascript:alert(1)"}).status_code == 400
    assert client.patch("/api/auth/me", headers=_h(a), json={"avatar": "data:image/png;base64," + "A" * 500_000}).status_code == 400
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    assert client.patch("/api/auth/me", headers=_h(a), json={"avatar": png}).json()["avatar"] == png
    assert client.patch("/api/auth/me", headers=_h(a), json={"avatar": ""}).json()["avatar"] is None
    # xóa tài khoản qua POST (thay cho DELETE có thân)
    assert client.post("/api/auth/me/delete", headers=_h(a), json={"password": "sai"}).status_code == 400
    assert client.post("/api/auth/me/delete", headers=_h(a), json={"password": PW}).status_code == 200
    assert _login(client, "moi@example.com").status_code == 401


def test_admin_list_and_admin_tools(client, admin_headers):
    boss = _signup(client, "sep@example.com")  # có trong ADMIN_EMAILS (conftest) -> thành quản trị sau khi xác thực email
    assert boss["user"]["role"] == "admin"
    assert client.get("/api/admin/overview", headers=_h(boss)).status_code == 200
    normal = _signup(client, "thuong@example.com")
    assert normal["user"]["role"] == "user" and client.get("/api/admin/overview", headers=_h(normal)).status_code == 403

    users = client.get("/api/admin/overview", headers=admin_headers).json()["data"]["users"]
    row = next(u for u in users if u["email"] == "thuong@example.com")
    assert row["is_verified"] is True and row["plan"] == "free" and row["last_login_at"]
    me = next(u for u in users if u["email"] == "admin@stockvision.local")
    assert client.patch(f"/api/admin/users/{me['id']}?is_active=false", headers=admin_headers).status_code == 400  # không tự khóa mình

    # cấp mật khẩu tạm (khi máy chủ chưa gửi được email)
    assert client.post(f"/api/admin/users/{row['id']}/reset-password", headers=_h(normal)).status_code == 403
    r = client.post(f"/api/admin/users/{row['id']}/reset-password", headers=admin_headers)
    assert r.status_code == 200
    temp = r.json()["temp_password"]
    assert client.get("/api/auth/me", headers=_h(normal)).status_code == 401
    assert _login(client, "thuong@example.com").status_code == 401
    t = _login(client, "thuong@example.com", temp)
    assert t.status_code == 200
    # khóa tài khoản -> đăng xuất ngay và không đăng nhập lại được
    assert client.patch(f"/api/admin/users/{row['id']}?is_active=false&plan=pro", headers=admin_headers).status_code == 200
    assert client.get("/api/auth/me", headers=_h(t.json())).status_code == 401
    assert _login(client, "thuong@example.com", temp).status_code == 403


def test_google_not_configured(client):
    assert client.post("/api/auth/google", json={"credential": "x.y.z"}).status_code == 503


def test_form_login_still_supported(client):
    """Form OAuth2 (Swagger "Authorize") vẫn dùng được song song với JSON."""
    r = client.post("/api/auth/login", data={"username": "demo@stockvision.local", "password": "Demo123!"})
    assert r.status_code == 200 and r.json()["token_type"] == "bearer" and r.json()["user"]["is_verified"] is True
    assert client.post("/api/auth/login", content=b"{khong phai json", headers={"content-type": "application/json"}).status_code == 400
    assert client.post("/api/auth/login", json={"identifier": "", "password": ""}).status_code == 401


# ------------------------------------------------------------------ kiểm thử đơn vị
def test_totp_rfc6238_vectors():
    from app.security import totp_now, totp_verify, totp_new_secret
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # "12345678901234567890"
    assert totp_now(secret, 59) == "287082"
    assert totp_now(secret, 1111111109) == "081804"
    assert totp_now(secret, 1234567890) == "005924"
    s = totp_new_secret()
    step = totp_verify(s, totp_now(s))
    assert step and totp_verify(s, totp_now(s), last_step=step) is None  # không dùng lại
    assert totp_verify(s, "12345") is None and totp_verify(s, "abcdef") is None
    assert totp_verify(s, totp_now(s, time.time() - 300)) is None  # mã quá cũ


def test_phone_and_password_rules():
    from fastapi import HTTPException
    from app.security import normalize_phone, validate_password, hash_password, verify_password
    assert normalize_phone("+84 912.345.678") == "0912345678" and normalize_phone("84912345678") == "0912345678"
    assert normalize_phone("") is None and normalize_phone(None) is None
    for bad in ("0212345678", "091234567", "09123456789", "abc"):
        with pytest.raises(HTTPException):
            normalize_phone(bad)
    validate_password("MatKhau123!")
    with pytest.raises(HTTPException):
        validate_password("user@x.com", email="user@x.com")
    h = hash_password("MatKhau123!")
    assert verify_password("MatKhau123!", h) and not verify_password("matkhau123!", h) and not verify_password("x", "hong")


def test_rate_limiter_blocks_after_limit():
    import asyncio
    from types import SimpleNamespace
    from fastapi import HTTPException
    from app.security import RateLimiter
    rl = RateLimiter(limit=3, window=60)
    req = SimpleNamespace(client=SimpleNamespace(host="1.2.3.4"), headers={})
    other = SimpleNamespace(client=SimpleNamespace(host="5.6.7.8"), headers={})

    async def run():
        for _ in range(3):
            await rl(req)
        with pytest.raises(HTTPException) as e:
            await rl(req)
        assert e.value.status_code == 429
        await rl(other)  # IP khác không bị ảnh hưởng

    asyncio.run(run())


def test_production_settings_are_strict():
    from app.config import Settings
    prod = Settings(_env_file=None, environment="production", smtp_host="", seed_test_accounts="auto")
    assert prod.is_production and not prod.should_seed_test_accounts and not prod.dev_codes
    assert not prod.verification_required and not prod.email_enabled  # chưa có SMTP -> không thể bắt xác thực email
    mail = Settings(_env_file=None, environment="production", smtp_host="smtp.example.com")
    assert mail.verification_required and mail.email_enabled and not mail.dev_codes
    assert Settings(_env_file=None, environment="production", seed_test_accounts="true").should_seed_test_accounts
    assert Settings(_env_file=None, admin_emails=" A@x.com, b@x.com ").admin_email_set == {"a@x.com", "b@x.com"}
    assert Settings(_env_file=None, cors_origins="https://a.github.io/, *").cors_list == ["https://a.github.io", "*"]


def test_ensure_schema_upgrades_old_database(tmp_path):
    """CSDL tạo từ bản cũ (bảng users chưa có cột tài khoản mới) được nâng cấp tại chỗ, tài khoản cũ coi như đã xác thực."""
    from sqlalchemy import create_engine, inspect, text
    from app.database import Base, ensure_schema
    eng = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE, full_name VARCHAR(120), password_hash VARCHAR(255) NOT NULL, "
                       "role VARCHAR(20), mode VARCHAR(20), risk_per_trade FLOAT, created_at DATETIME, is_active BOOLEAN)"))
        c.execute(text("INSERT INTO users (email, full_name, password_hash, role, mode, risk_per_trade, is_active) VALUES ('cu@x.com', 'Cũ', 'h', 'user', 'pro', 0.01, 1)"))
    Base.metadata.create_all(bind=eng)
    added = ensure_schema(eng)
    assert "users.phone" in added and "users.is_verified" in added and "users.totp_enabled" in added
    cols = {c["name"] for c in inspect(eng).get_columns("users")}
    assert {"phone", "is_verified", "plan", "google_sub", "failed_logins", "locked_until", "backup_codes"} <= cols
    assert {"auth_sessions", "otp_codes"} <= set(inspect(eng).get_table_names())
    idx = {i["name"]: i for i in inspect(eng).get_indexes("users")}
    assert idx["ix_users_phone"]["unique"] and idx["ix_users_google_sub"]["unique"]
    with eng.begin() as c:
        row = c.execute(text("SELECT is_verified, plan, failed_logins, totp_enabled FROM users WHERE email='cu@x.com'")).one()
    assert bool(row[0]) is True and row[1] == "free" and row[2] == 0 and bool(row[3]) is False
    assert ensure_schema(eng) == []  # chạy lại không làm gì
    eng.dispose()

def test_production_locks_leftover_test_accounts(tmp_path):
    """Chuyển CSDL phát triển sang production: tài khoản thử còn mật khẩu mặc định bị khóa + thu hồi phiên, tài khoản đã đổi mật khẩu thì giữ."""
    from datetime import datetime, timedelta
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import sessionmaker
    from app.bootstrap import TEST_ACCOUNTS, lock_test_accounts
    from app.database import Base
    from app.models import AuthSession, User
    from app.security import hash_password
    eng = create_engine(f"sqlite:///{(tmp_path / 'prod.db').as_posix()}")
    Base.metadata.create_all(bind=eng)
    db = sessionmaker(bind=eng)()
    (admin_email, admin_pw, _, _), (demo_email, _, _, _) = TEST_ACCOUNTS
    admin = User(email=admin_email, full_name="A", password_hash=hash_password(admin_pw), role="admin", is_verified=True)
    demo = User(email=demo_email, full_name="D", password_hash=hash_password("DaDoiMatKhau99"), role="user", is_verified=True)
    db.add_all([admin, demo])
    db.flush()
    now = datetime.utcnow()
    db.add(AuthSession(id="s-admin", user_id=admin.id, refresh_hash="x", created_at=now, last_used_at=now, expires_at=now + timedelta(days=1)))
    db.commit()
    assert lock_test_accounts(db) == [admin_email]
    assert db.scalar(select(User.is_active).where(User.email == admin_email)) is False
    assert db.scalar(select(User.is_active).where(User.email == demo_email)) is True
    assert db.get(AuthSession, "s-admin").revoked_at is not None
    assert lock_test_accounts(db) == []  # chạy lại không làm gì
    db.close()
    eng.dispose()


def test_client_ip_prefers_cloudflare_header(monkeypatch):
    """Sau Cloudflare: lấy IP từ CF-Connecting-IP (không giả mạo được), không lấy phần đầu X-Forwarded-For do máy khách chèn."""
    from types import SimpleNamespace
    from app import security
    req = SimpleNamespace(headers={"cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4, 203.0.113.9"}, client=SimpleNamespace(host="127.0.0.1"))
    monkeypatch.setattr(security, "get_settings", lambda: SimpleNamespace(trust_proxy=True))
    assert security.client_ip(req) == "203.0.113.9"
    req.headers = {"x-forwarded-for": "198.51.100.7, 10.0.0.1"}
    assert security.client_ip(req) == "198.51.100.7"
    monkeypatch.setattr(security, "get_settings", lambda: SimpleNamespace(trust_proxy=False))
    assert security.client_ip(req) == "127.0.0.1"


def test_grant_admin_cli(tmp_path):
    """Công cụ dòng lệnh cấp quyền quản trị cho tài khoản đã đăng ký (dùng khi chưa có SMTP để xác thực email)."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database import Base
    from app.manage import grant_admin
    from app.models import User
    eng = create_engine(f"sqlite:///{(tmp_path / 'manage.db').as_posix()}")
    Base.metadata.create_all(bind=eng)
    db = sessionmaker(bind=eng)()
    db.add(User(email="chu@example.com", full_name="Chu", password_hash="x", is_verified=False))
    db.commit()
    assert grant_admin(db, "khong-co@example.com") is None
    u = grant_admin(db, " Chu@Example.com ")
    assert u is not None and u.role == "admin" and u.is_verified is True
    db.close()
    eng.dispose()


def test_extra_env_file(tmp_path, monkeypatch):
    """SV_ENV_FILE trỏ tới tệp cấu hình bổ sung (máy chủ công khai dùng backend/.env.production), ghi đè backend/.env."""
    from app.config import Settings, env_files
    f = tmp_path / "prod.env"
    f.write_text("# may chu cong khai\nAPP_NAME=Ban thu\nLOT_SIZE=10\n", encoding="utf-8")
    monkeypatch.setenv("SV_ENV_FILE", str(f))
    assert env_files()[-1] == str(f)
    s = Settings(_env_file=env_files())
    assert s.app_name == "Ban thu" and s.lot_size == 10
    monkeypatch.delenv("SV_ENV_FILE")
    assert str(f) not in env_files()

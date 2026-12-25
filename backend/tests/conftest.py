"""Cấu hình kiểm thử: CSDL SQLite tạm, dữ liệu DEMO 1 năm (nhanh), TestClient với lifespan (khởi động đầy đủ)."""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

_tmp = Path(tempfile.mkdtemp(prefix="svai-test-"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_tmp / 'test.db').as_posix()}"
os.environ["DATA_PROVIDER"] = "demo"
os.environ["DEMO_SEED"] = "99"
os.environ["DEMO_YEARS"] = "2"
os.environ["JWT_SECRET"] = "khoa-kiem-thu-dai-hon-32-ky-tu-cho-hs256"
os.environ["LLM_PROVIDER"] = "none"
# Tài khoản: môi trường phát triển, không SMTP -> mã OTP trả về qua `dev_code`; nới giới hạn tần suất vì mọi test chung một IP
os.environ["ENVIRONMENT"] = "development"
os.environ["SMTP_HOST"] = ""
os.environ["REQUIRE_EMAIL_VERIFICATION"] = "true"
os.environ["SEED_TEST_ACCOUNTS"] = "auto"
os.environ["AUTH_RATE_PER_MINUTE"] = "100000"
os.environ["OTP_RESEND_SECONDS"] = "60"
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["ADMIN_EMAILS"] = "sep@example.com"
os.environ["STARTUP_BLOCKING"] = "true"


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as c:
        yield c


def _login(client, email, password):
    r = client.post("/api/auth/login", data={"username": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session")
def user_headers(client):
    return _login(client, "demo@stockvision.local", "Demo123!")


@pytest.fixture(scope="session")
def admin_headers(client):
    return _login(client, "admin@stockvision.local", "Admin123!")

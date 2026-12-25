"""Cấu hình ứng dụng StockVision AI (đọc từ biến môi trường / .env)."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    # Đọc backend/.env dù tiến trình được khởi động từ thư mục nào; .env ở thư mục hiện tại (nếu có) ghi đè lên.
    model_config = SettingsConfigDict(env_file=(str(BACKEND_DIR / ".env"), ".env"), env_file_encoding="utf-8", extra="ignore")

    app_name: str = "StockVision AI"
    app_version: str = "0.1.0"
    algo_version: str = "sv-rules-0.1"
    environment: str = "development"

    # Cơ sở dữ liệu: SQLite khi chạy cục bộ, PostgreSQL/TimescaleDB khi chạy Docker
    database_url: str = "sqlite:///./stockvision.db"
    redis_url: str | None = None

    # Nguồn dữ liệu: demo (mô phỏng) | public (thật, nguồn công khai không cần khóa) | vnstock (thật, cần khóa Open API)
    data_provider: str = "demo"
    demo_seed: int = 99
    demo_years: int = 3
    # vnstock 6: nguồn giá (ssi | dnse | tcbs | fhsc) và nguồn BCTC (chỉ fhsc có). Khóa đặt trong .env: SSI_API_KEY...
    vnstock_source: str = "ssi"
    vnstock_fundamental_source: str = "fhsc"

    # Bảo mật
    jwt_secret: str = "doi-khoa-nay-truoc-khi-trien-khai"
    jwt_expire_minutes: int = 60 * 24 * 7  # giữ để tương thích .env cũ; phiên mới dùng access/refresh bên dưới
    # "*" = cho mọi nguồn gọi API (an toàn vì xác thực bằng header Bearer, không dùng cookie)
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Tài khoản và phiên đăng nhập
    access_token_minutes: int = 60
    refresh_token_days: int = 30          # khi chọn "Ghi nhớ đăng nhập"
    refresh_token_days_short: int = 1     # khi không ghi nhớ
    require_email_verification: bool = True
    otp_ttl_minutes: int = 10
    otp_max_attempts: int = 5
    otp_resend_seconds: int = 60
    login_max_failures: int = 5
    login_lock_minutes: int = 15
    auth_rate_per_minute: int = 30        # giới hạn riêng cho các endpoint đăng nhập/đăng ký/OTP theo IP
    admin_emails: str = ""                # danh sách email (phẩy) tự được cấp quyền quản trị khi đăng ký/đăng nhập
    seed_test_accounts: str = "auto"      # auto = chỉ tạo tài khoản thử khi ENVIRONMENT != production | true | false
    allow_registration: bool = True       # false = đóng đăng ký tài khoản mới (kể cả qua Google); tài khoản đã có vẫn đăng nhập bình thường
    google_client_id: str | None = None   # OAuth Client ID (Web) để bật "Đăng nhập với Google"
    frontend_url: str = "http://localhost:3000"
    trust_proxy: bool = False             # true khi chạy sau proxy (Render, Nginx...) để lấy IP thật từ X-Forwarded-For
    startup_blocking: bool = True         # false = mở cổng ngay, đồng bộ + tính toán chạy nền (hợp với máy chủ miễn phí)

    # Gửi email (OTP xác thực, đặt lại mật khẩu, thông báo bảo mật). Bỏ trống SMTP_HOST = chưa gửi được email.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    smtp_tls: bool = True

    # Trợ lý AI (có thể đổi nhà cung cấp): none | anthropic | openai | openai_compatible
    llm_provider: str = "none"
    llm_api_key: str | None = None
    llm_model: str | None = None
    llm_base_url: str | None = None

    # Kênh thông báo ngoài (tùy chọn)
    telegram_bot_token: str | None = None
    telegram_chat_id: str | None = None

    # Phí/thuế mặc định (VN): phí giao dịch 0,15%, thuế bán 0,1%
    fee_rate: float = 0.0015
    sell_tax_rate: float = 0.001
    lot_size: int = 100

    @field_validator("database_url")
    @classmethod
    def _normalize_db_url(cls, v: str) -> str:
        # Nhiều nhà cung cấp (Render, Heroku, một số chuỗi Neon) trả "postgres://" – SQLAlchemy 2 chỉ nhận "postgresql://".
        return "postgresql://" + v[len("postgres://"):] if v.startswith("postgres://") else v

    @property
    def cors_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() in ("production", "prod")

    @property
    def email_enabled(self) -> bool:
        return bool((self.smtp_host or "").strip())

    @property
    def dev_codes(self) -> bool:
        """Môi trường phát triển chưa có SMTP: mã OTP được trả kèm phản hồi API để thử luồng (không bao giờ bật ở production)."""
        return not self.is_production and not self.email_enabled

    @property
    def verification_required(self) -> bool:
        """Bắt xác thực email khi đăng ký. Production chưa cấu hình SMTP thì không thể gửi mã -> tài khoản dùng được ngay."""
        return self.require_email_verification and (self.email_enabled or self.dev_codes)

    @property
    def should_seed_test_accounts(self) -> bool:
        v = self.seed_test_accounts.strip().lower()
        return v in ("1", "true", "yes", "on") or (v in ("", "auto") and not self.is_production)

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def google_enabled(self) -> bool:
        return bool((self.google_client_id or "").strip())


def env_files() -> tuple[str, ...]:
    """Các tệp cấu hình theo thứ tự đọc (tệp sau ghi đè tệp trước): backend/.env, .env ở thư mục hiện tại,
    rồi tệp chỉ định bằng biến môi trường SV_ENV_FILE (ví dụ backend/.env.production cho máy chủ công khai)."""
    extra = os.environ.get("SV_ENV_FILE", "").strip()
    return tuple(f for f in (str(BACKEND_DIR / ".env"), ".env", extra) if f)


@lru_cache
def get_settings() -> Settings:
    return Settings(_env_file=env_files())

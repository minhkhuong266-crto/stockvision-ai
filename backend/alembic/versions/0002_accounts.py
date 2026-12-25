"""He thong tai khoan: cot mo rong cua users (phone, is_verified, 2FA, khoa dang nhap, Google...), bang auth_sessions va otp_codes.

Revision ID: 0002_accounts
Revises: 0001_initial
Create Date: 2026-12-24
"""
from __future__ import annotations

from alembic import op

from app.database import Base, ensure_schema
from app import models  # noqa: F401

revision = "0002_accounts"
down_revision = "0001_initial"
branch_labels = None
depends_on = None

USER_COLUMNS = ["phone", "is_verified", "avatar", "plan", "plan_expires_at", "google_sub", "totp_secret", "totp_enabled", "totp_last_step",
                "backup_codes", "failed_logins", "locked_until", "last_login_at", "password_changed_at", "accepted_terms_at"]


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)  # auth_sessions, otp_codes
    ensure_schema(bind)  # them cot/chi muc con thieu vao bang users da co; tai khoan cu duoc danh dau da xac thuc


def downgrade() -> None:
    op.drop_table("otp_codes")
    op.drop_table("auth_sessions")
    with op.batch_alter_table("users") as batch:
        for name in ("ix_users_phone", "ix_users_google_sub"):
            batch.drop_index(name)
        for col in USER_COLUMNS:
            batch.drop_column(col)

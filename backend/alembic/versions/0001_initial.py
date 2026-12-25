"""Khởi tạo toàn bộ lược đồ StockVision AI (20 bảng) + hypertable TimescaleDB cho price_bars nếu có.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-24
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

from app.database import Base
from app import models  # noqa: F401

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    # Tạo mọi bảng từ metadata của ORM (idempotent nhờ checkfirst)
    Base.metadata.create_all(bind=bind, checkfirst=True)

    if bind.dialect.name == "postgresql":
        # TimescaleDB: biến price_bars thành hypertable theo cột date (nếu extension có sẵn).
        # Hypertable yêu cầu mọi ràng buộc duy nhất phải chứa cột phân vùng -> thay khóa chính (id) bằng (ticker, date).
        has_ts = bind.execute(sa.text("SELECT 1 FROM pg_extension WHERE extname='timescaledb'")).scalar()
        if has_ts:
            op.execute("ALTER TABLE price_bars DROP CONSTRAINT IF EXISTS price_bars_pkey")
            op.execute("ALTER TABLE price_bars DROP CONSTRAINT IF EXISTS uq_bar")
            op.execute("ALTER TABLE price_bars ADD PRIMARY KEY (ticker, date)")
            op.execute("SELECT create_hypertable('price_bars', 'date', chunk_time_interval => INTERVAL '180 days', if_not_exists => TRUE, migrate_data => TRUE)")


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)

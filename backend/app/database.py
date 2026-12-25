from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker, Session

from .config import get_settings

settings = get_settings()

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=True, future=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def _ensure(conn) -> list[str]:
    from sqlalchemy import inspect, text
    from sqlalchemy.schema import CreateColumn

    insp = inspect(conn)
    tables = set(insp.get_table_names())
    added: list[str] = []
    for table in Base.metadata.sorted_tables:
        if table.name not in tables:
            continue
        have = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name not in have:
                # Chỉ sinh "tên KIỂU [DEFAULT ..] [NOT NULL]" – cột NOT NULL mới phải có server_default trong models.py
                conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN {CreateColumn(col).compile(dialect=conn.dialect)}'))
                added.append(f"{table.name}.{col.name}")
        if any(a.startswith(table.name + ".") for a in added):
            have_idx = {i["name"] for i in inspect(conn).get_indexes(table.name)}
            for idx in table.indexes:
                if idx.name not in have_idx:
                    idx.create(conn, checkfirst=True)
    if "users.is_verified" in added:
        # Tài khoản tạo trước khi có bước xác thực email được coi là đã xác thực (không khóa người dùng cũ).
        conn.execute(text("UPDATE users SET is_verified = :v"), {"v": True})
    return added


def ensure_schema(bind=None) -> list[str]:
    """Nâng cấp tại chỗ CSDL đã có: thêm cột/chỉ mục ORM mới mà bảng cũ còn thiếu (create_all không sửa bảng đã tồn tại).

    Dùng cho bản chạy SQLite không qua Alembic; migration 0002 cũng gọi hàm này nên hai đường cho cùng kết quả.
    """
    from sqlalchemy.engine import Engine

    bind = bind if bind is not None else engine
    if isinstance(bind, Engine):
        with bind.begin() as conn:
            return _ensure(conn)
    return _ensure(bind)  # Connection đang nằm trong giao dịch của Alembic


def get_db():
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()

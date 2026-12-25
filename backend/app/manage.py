"""Công cụ dòng lệnh cho người vận hành máy chủ – chạy ngay trên máy chủ, không đi qua mạng.

    python -m app.manage make-admin ban@example.com   # cấp quyền quản trị cho tài khoản đã đăng ký
    python -m app.manage list-users                   # liệt kê tài khoản

Dùng cùng cấu hình với máy chủ: backend/.env, cộng tệp trong biến môi trường SV_ENV_FILE nếu có
(scripts/start-public-server.ps1 đặt biến này thành backend/.env.production).

Cần công cụ này vì khi chưa cấu hình SMTP, email không được xác thực nên ADMIN_EMAILS không tự cấp quyền
(nếu tự cấp thì ai đăng ký trước bằng email đó sẽ chiếm quyền quản trị).
"""
from __future__ import annotations

import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import AuditLog, User


def grant_admin(db: Session, email: str) -> User | None:
    """Cấp quyền quản trị và đánh dấu email đã xác thực. Trả None nếu chưa có tài khoản dùng email này."""
    u = db.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))
    if u is None:
        return None
    u.role, u.is_verified = "admin", True
    db.add(AuditLog(user_id=u.id, action="grant_admin_cli", detail={}))
    db.commit()
    return u


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")  # cửa sổ lệnh Windows không mặc định UTF-8
    if not args or args[0] not in ("make-admin", "list-users") or (args[0] == "make-admin" and len(args) != 2):
        print(__doc__)
        return 2

    from .database import SessionLocal

    db = SessionLocal()
    try:
        if args[0] == "list-users":
            rows = db.scalars(select(User).order_by(User.id)).all()
            for u in rows:
                flags = ", ".join(f for f, on in (("quản trị", u.role == "admin"), ("đã xác thực", u.is_verified), ("ĐÃ KHÓA", not u.is_active)) if on)
                print(f"{u.id:>4}  {u.email:<40} {flags}")
            print(f"Tổng: {len(rows)} tài khoản")
            return 0
        u = grant_admin(db, args[1])
        if u is None:
            print(f"Chưa có tài khoản nào dùng email {args[1]}. Hãy đăng ký trong ứng dụng trước rồi chạy lại lệnh này.")
            return 1
        print(f"Đã cấp quyền quản trị cho {u.email}. Đăng xuất rồi đăng nhập lại trong ứng dụng để thấy mục Quản trị.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())

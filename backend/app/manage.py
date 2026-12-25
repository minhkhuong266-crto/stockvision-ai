"""Công cụ dòng lệnh cho người vận hành máy chủ – chạy ngay trên máy chủ, không đi qua mạng.

    python -m app.manage make-admin ban@example.com   # cấp quyền quản trị cho tài khoản đã đăng ký
    python -m app.manage list-users                   # liệt kê tài khoản
    python -m app.manage check-data [MÃ] [NGUỒN]      # thử nguồn dữ liệu thật từng bước (mặc định mã FPT)

Dùng cùng cấu hình với máy chủ: backend/.env, cộng tệp trong biến môi trường SV_ENV_FILE nếu có
(scripts/start-public-server.ps1 đặt biến này thành backend/.env.production).

make-admin: cần vì khi chưa cấu hình SMTP, email không được xác thực nên ADMIN_EMAILS không tự cấp quyền
(nếu tự cấp thì ai đăng ký trước bằng email đó sẽ chiếm quyền quản trị).

check-data: gọi thẳng adapter dữ liệu thật dù DATA_PROVIDER đang là gì, chỉ đọc, không ghi vào cơ sở dữ liệu và
không in giá trị khóa. NGUỒN là `public` (nguồn công khai, không cần khóa) hoặc `vnstock` (cần khóa Open API);
bỏ trống thì lấy theo DATA_PROVIDER, còn nếu đang là demo thì thử `public`. Dùng để biết nguồn đã dùng được chưa
trước khi chuyển ứng dụng sang dữ liệu thật.
"""
from __future__ import annotations

import os
import sys
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import AuditLog, User


def _redact(text: str) -> str:
    """Che giá trị khóa nếu thông báo lỗi của nguồn lỡ chứa nó."""
    for k, v in os.environ.items():
        if v and len(v) >= 6 and k.endswith(("_API_KEY", "_API_SECRET")):
            text = text.replace(v, "***")
    return text


def _reason(exc: Exception) -> str:
    lines = [ln.strip() for ln in str(exc).splitlines() if ln.strip()]
    return _redact(lines[0][:300]) if lines else type(exc).__name__


def _vn(x: float, digits: int = 0) -> str:
    """Số kiểu Việt Nam: 95.000 hoặc 1.234,56."""
    return f"{x:,.{digits}f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _real_provider(source: str | None, out):
    """Tạo adapter dữ liệu thật theo tên nguồn và in dòng cấu hình. Trả None nếu tên nguồn sai hoặc khởi tạo lỗi."""
    from .config import get_settings

    s = get_settings()
    name = (source or s.data_provider).strip().lower()
    name = "public" if name == "demo" else name
    try:
        if name == "public":
            from .providers.public_provider import PublicProvider

            out("1. Cấu hình      nguồn công khai, không cần khóa (giá: DNSE Entrade · khối ngoại, báo cáo tài chính: CafeF)")
            return PublicProvider()
        if name == "vnstock":
            from .providers import vnstock_provider as vp

            vp._load_env_keys()
            src, fsrc = s.vnstock_source.lower(), s.vnstock_fundamental_source.lower()
            out(f"1. Cấu hình      vnstock · nguồn giá: {src} · nguồn báo cáo tài chính: {fsrc}")
            for var in dict.fromkeys(vp.KEY_VARS.get(src, []) + vp.KEY_VARS.get(fsrc, [])):
                state = "đã điền" if os.environ.get(var) else "chưa thấy trong backend/.env (bỏ qua nếu đã lưu bằng `vnstock keys set`)"
                out(f"   {var}: {state}")
            return vp.VnstockProvider()
        out(f"1. Cấu hình      LỖI – không có nguồn {name!r}; dùng `public` hoặc `vnstock`")
    except Exception as exc:
        out(f"   LỖI khởi tạo – {_reason(exc)}")
    return None


def check_data(provider=None, ticker: str = "FPT", out=print, source: str | None = None) -> int:
    """Thử nguồn dữ liệu thật từng bước. Trả 0 khi phần bắt buộc (chỉ số + cổ phiếu, đúng đơn vị) đạt, ngược lại 1.

    `provider` để trống thì tạo adapter theo `source` (public | vnstock) hoặc theo cấu hình; kiểm thử truyền vào một provider giả.
    """
    ticker = ticker.strip().upper()
    today = date.today()
    out("Thử nguồn dữ liệu thật – chỉ đọc, không ghi gì vào cơ sở dữ liệu, không in giá trị khóa.")
    if provider is None:
        provider = _real_provider(source, out)
        if provider is None:
            out("Kết luận: chưa dùng được.")
            return 1

    ok = True

    def bars(step: str, code: str, days: int, lo: float, hi: float, unit: str, digits: int):
        """Lấy nến ngày và kiểm tra: có dữ liệu, giá đóng cửa nằm trong khoảng hợp lý (sai đơn vị là lộ ngay), không quá cũ."""
        nonlocal ok
        try:
            df = provider.get_daily_bars(code, today - timedelta(days=days), today)
            if df is None or df.empty:
                raise ValueError("nguồn trả về rỗng")
            last = df.iloc[-1]
            close = float(last["close"])
        except Exception as exc:
            ok = False
            out(f"{step} LỖI – {_reason(exc)}")
            return None
        text = f"{len(df)} phiên, mới nhất {last['date']}, đóng cửa {_vn(close, digits)} {unit}"
        if not lo <= close <= hi:
            ok = False
            out(f"{step} SAI ĐƠN VỊ – {text} (chờ đợi trong khoảng {_vn(lo)}–{_vn(hi)} {unit})")
        elif (today - last["date"]).days > 10:
            ok = False
            out(f"{step} DỮ LIỆU CŨ – {text} (phiên mới nhất cách hôm nay hơn 10 ngày)")
        else:
            out(f"{step} ĐẠT – {text}")
        return df

    bars("2. VN-Index     ", "VNINDEX", 14, 100, 10_000, "điểm", 2)
    df = bars(f"3. Cổ phiếu {ticker:<4}", ticker, 30, 1_000, 2_000_000, "đồng", 0)

    if df is not None:
        days_ff = int((df["foreign_net"] != 0).sum()) if "foreign_net" in df.columns else 0
        out(f"4. Khối ngoại    {'CÓ – ' + str(days_ff) + ' phiên có số liệu' if days_ff else 'KHÔNG CÓ – cột khối ngoại sẽ bằng 0 với nguồn này'}")
        try:
            n = len(provider.get_intraday(ticker, df.iloc[-1]["date"]))
            out(f"5. Nến phút      {'CÓ – ' + str(n) + ' nến của phiên mới nhất' if n else 'KHÔNG CÓ – màn hình trong phiên dùng nến ngày'}")
        except Exception as exc:
            out(f"5. Nến phút      KHÔNG CÓ – {_reason(exc)}")

    try:
        funds = provider.get_fundamentals(ticker)
        if funds:
            keys = ", ".join(sorted(k for k, v in funds[-1]["data"].items() if v is not None)[:8])
            out(f"6. Báo cáo TC    CÓ – {len(funds)} quý, mới nhất {funds[-1]['period']} ({keys}…)")
        else:
            out("6. Báo cáo TC    KHÔNG CÓ – nguồn trả về rỗng")
    except Exception as exc:
        out(f"6. Báo cáo TC    KHÔNG CÓ – {_reason(exc)}")

    if ok:
        out("Kết luận: nguồn dùng được cho dữ liệu giá. Mục 4–6 không bắt buộc; thiếu mục nào thì màn hình tương ứng thiếu số liệu.")
        return 0
    out("Kết luận: chưa dùng được – xem dòng LỖI/SAI ĐƠN VỊ/DỮ LIỆU CŨ ở trên.")
    return 1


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
    want = {"make-admin": (2, 2), "list-users": (1, 1), "check-data": (1, 3)}.get(args[0] if args else "")
    if want is None or not want[0] <= len(args) <= want[1]:
        print(__doc__)
        return 2
    if args[0] == "check-data":
        # Tên nguồn có thể đứng ở bất kỳ vị trí nào sau lệnh: `check-data public`, `check-data VCB vnstock`...
        sources = [a.lower() for a in args[1:] if a.lower() in ("public", "vnstock")]
        tickers = [a for a in args[1:] if a.lower() not in ("public", "vnstock")]
        return check_data(ticker=tickers[0] if tickers else "FPT", source=sources[0] if sources else None)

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

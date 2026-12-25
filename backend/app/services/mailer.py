"""Gửi email qua SMTP (OTP, đặt lại mật khẩu, thông báo bảo mật).

- Có SMTP_HOST: gửi thật, chạy ở luồng nền để không chặn yêu cầu.
- Chưa có SMTP_HOST: chỉ ghi log (và ở môi trường phát triển, mã OTP được trả kèm phản hồi API để thử luồng).
"""
from __future__ import annotations

import logging
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formataddr

from ..config import get_settings

log = logging.getLogger("stockvision.mail")

APP = "StockVision AI"


def _send(to: str, subject: str, text: str) -> None:
    s = get_settings()
    msg = EmailMessage()
    sender = s.smtp_from or s.smtp_user or "no-reply@stockvision.local"
    msg["From"] = formataddr((APP, sender))
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    try:
        if s.smtp_port == 465:
            with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=20, context=ssl.create_default_context()) as smtp:
                if s.smtp_user:
                    smtp.login(s.smtp_user, s.smtp_password or "")
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
                if s.smtp_tls:
                    smtp.starttls(context=ssl.create_default_context())
                if s.smtp_user:
                    smtp.login(s.smtp_user, s.smtp_password or "")
                smtp.send_message(msg)
        log.info("Đã gửi email '%s' tới %s", subject, to)
    except Exception as exc:  # không làm hỏng yêu cầu của người dùng vì lỗi SMTP
        log.error("Gửi email tới %s thất bại: %s", to, exc)


def send_email(to: str, subject: str, text: str) -> bool:
    """Trả về True nếu email được đưa vào hàng gửi thật; False nếu máy chủ chưa cấu hình SMTP."""
    s = get_settings()
    if not s.email_enabled:
        if s.is_production:
            log.warning("Chưa cấu hình SMTP nên không gửi được email '%s' tới %s", subject, to)
        else:
            log.info("[EMAIL chưa gửi – thiếu SMTP] Tới: %s | %s\n%s", to, subject, text)
        return False
    threading.Thread(target=_send, args=(to, subject, text), daemon=True).start()
    return True


PURPOSE_TEXT = {
    "verify_email": ("xác thực tài khoản", "hoàn tất đăng ký"),
    "reset_password": ("đặt lại mật khẩu", "đặt lại mật khẩu"),
    "change_email": ("xác nhận email mới", "đổi email đăng nhập"),
}


def send_otp(to: str, code: str, purpose: str, minutes: int) -> bool:
    what, action = PURPOSE_TEXT.get(purpose, ("xác thực", "tiếp tục"))
    text = (
        f"Xin chào,\n\nMã {what} {APP} của bạn là: {code}\n\n"
        f"Nhập mã này trong ứng dụng để {action}. Mã có hiệu lực {minutes} phút và chỉ dùng được một lần.\n"
        f"Nếu bạn không yêu cầu, hãy bỏ qua email này và không chia sẻ mã cho bất kỳ ai.\n\n— {APP}"
    )
    return send_email(to, f"{code} là mã {what} {APP}", text)


def send_security_notice(to: str, title: str, detail: str) -> bool:
    text = f"Xin chào,\n\n{title}.\n{detail}\n\nNếu không phải bạn thực hiện, hãy đổi mật khẩu ngay và đăng xuất khỏi mọi thiết bị trong mục Tài khoản → Bảo mật.\n\n— {APP}"
    return send_email(to, f"[{APP}] {title}", text)

# Hệ thống tài khoản

## 1. Tính năng

| Nhóm | Có gì |
|---|---|
| Đăng ký | Họ tên, email, số điện thoại (tùy chọn), mật khẩu + nhập lại, thước đo độ mạnh, đồng ý điều khoản; xác thực email bằng mã 6 số |
| Đăng nhập | Email **hoặc** số điện thoại + mật khẩu; hiện/ẩn mật khẩu; *Ghi nhớ đăng nhập* (30 ngày / 1 ngày); Đăng nhập với Google (khi đã cấu hình) |
| Quên mật khẩu | Mã 6 số gửi qua email → đặt mật khẩu mới → đăng xuất mọi thiết bị |
| Xác thực hai lớp | TOTP (Google Authenticator, Microsoft Authenticator, 1Password, Mật khẩu của iPhone): quét QR, 8 mã dự phòng dùng một lần |
| Thiết bị | Danh sách phiên đang đăng nhập (thiết bị, trình duyệt, IP, lần hoạt động cuối), đăng xuất từng thiết bị hoặc tất cả thiết bị khác |
| Hồ sơ | Ảnh đại diện, họ tên, số điện thoại, chế độ Người mới/Chuyên nghiệp, mức rủi ro mỗi lệnh |
| Bảo mật | Đổi mật khẩu, đổi email (xác thực mã ở email mới), liên kết/hủy liên kết Google, xóa tài khoản vĩnh viễn |
| Quản trị | *Cài đặt → Quản trị*: danh sách người dùng, khóa/mở, đổi quyền, gán gói Free/Pro, cấp mật khẩu tạm, nhật ký kiểm toán |

Giao diện: `/login`, `/register`, `/forgot-password`, `/account` (4 tab), `/terms`, `/privacy`.

## 2. Cấu hình (`backend/.env`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `ENVIRONMENT` | `development` | `production` khi mở ra Internet: tắt tài khoản thử, không trả mã ra màn hình, bắt buộc `JWT_SECRET` mạnh |
| `JWT_SECRET` | *(phải đổi)* | Khóa ký token, ≥ 32 ký tự |
| `ACCESS_TOKEN_MINUTES` | `60` | Hạn access token |
| `REFRESH_TOKEN_DAYS` / `_SHORT` | `30` / `1` | Hạn phiên khi có / không *Ghi nhớ đăng nhập* (tự gia hạn mỗi lần dùng) |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Bắt xác thực email khi đăng ký |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCK_MINUTES` | `5` / `15` | Khóa tạm sau N lần sai mật khẩu |
| `ADMIN_EMAILS` | trống | Email tự thành quản trị viên sau khi xác thực |
| `SEED_TEST_ACCOUNTS` | `auto` | Tạo `demo@`/`admin@stockvision.local`; `auto` = chỉ khi không phải production |
| `ALLOW_REGISTRATION` | `true` | `false` = đóng đăng ký tài khoản mới (kể cả tài khoản mới qua Google). Tài khoản đã có vẫn đăng nhập, đổi/đặt lại mật khẩu bình thường; màn hình Đăng nhập và Đăng ký báo "đang đóng đăng ký". Muốn thêm người: đặt lại `true`, khởi động lại, cho họ đăng ký, rồi đóng lại |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_TLS` | trống | Gửi email |
| `GOOGLE_CLIENT_ID` | trống | Bật nút Google |
| `TRUST_PROXY` | `false` | `true` khi chạy sau proxy (Render, Nginx) |

### Khi chưa cấu hình SMTP

| | `development` | `production` |
|---|---|---|
| Xác thực email khi đăng ký | Có – mã 6 số hiện ngay trên màn hình | **Bỏ qua** (không gửi được mã) |
| Quên mật khẩu | Có – mã hiện trên màn hình | Không dùng được; quản trị viên cấp mật khẩu tạm |
| Đổi email | Có – mã hiện trên màn hình | Đổi ngay, không cần mã |

### Gửi email bằng Gmail

1. Bật xác minh 2 bước cho tài khoản Google, tạo **mật khẩu ứng dụng** tại https://myaccount.google.com/apppasswords.
2. Điền vào `backend/.env` (tự bạn điền – không gửi mật khẩu này cho ai):

   ```ini
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=<địa chỉ gmail>
   SMTP_PASSWORD=<mật khẩu ứng dụng 16 ký tự>
   SMTP_FROM=StockVision AI <địa chỉ gmail>
   ```
3. Khởi động lại backend.

### Đăng nhập với Google

1. https://console.cloud.google.com → *APIs & Services* → *Credentials* → *Create credentials* → *OAuth client ID* → loại **Web application**.
2. *Authorized JavaScript origins*: thêm địa chỉ trang ứng dụng, ví dụ `https://<tai-khoan>.github.io` và `http://localhost:3000`.
3. Chép *Client ID* (dạng `...apps.googleusercontent.com`) vào `GOOGLE_CLIENT_ID`, khởi động lại backend. Không cần Client Secret.

Chưa kiểm thử với Google thật (cần Client ID của bạn); phần xác minh token đã có kiểm thử đơn vị cho trường hợp chưa cấu hình.

## 3. Thiết kế bảo mật

- **Mật khẩu**: PBKDF2-SHA256 200.000 vòng, muối riêng từng tài khoản. Quy tắc: 8–128 ký tự, có chữ và số, không nằm trong danh sách mật khẩu phổ biến, không trùng email/số điện thoại.
- **Phiên**: access token JWT 60 phút gắn với một dòng trong bảng `auth_sessions`; refresh token ngẫu nhiên, máy chủ chỉ lưu SHA-256. Mỗi lần làm mới, refresh token được **xoay vòng**; dùng lại token cũ sau 60 giây → thu hồi cả phiên (dấu hiệu bị đánh cắp).
- **Thu hồi**: đổi mật khẩu → đăng xuất các thiết bị khác; đặt lại mật khẩu hoặc bị quản trị viên khóa → đăng xuất mọi thiết bị.
- **Tài khoản thử**: khi chạy `ENVIRONMENT=production`, tài khoản `demo@`/`admin@stockvision.local` còn sót trong cơ sở dữ liệu mà vẫn dùng mật khẩu mặc định sẽ tự bị khóa lúc khởi động.
- **Mã email**: 6 số, lưu dạng băm HMAC, hạn 10 phút, tối đa 5 lần nhập sai, gửi lại sau 60 giây.
- **Chống dò**: khóa tài khoản 15 phút sau 5 lần sai; giới hạn 30 yêu cầu xác thực/phút mỗi IP; thông báo lỗi đăng nhập không tiết lộ email có tồn tại hay không.
- **2FA**: TOTP RFC 6238, chống dùng lại mã trong cùng chu kỳ; mã dự phòng lưu dạng băm.
- **Google**: xác minh chữ ký ID token bằng khóa công khai của Google, kiểm tra `aud`, `iss`, `email_verified`.
- **CORS**: xác thực bằng header `Authorization: Bearer`, không dùng cookie → không có rủi ro CSRF, cho phép `CORS_ORIGINS=*`.
- **Trình duyệt**: token lưu trong `localStorage` (cần thiết cho bản tĩnh khác tên miền với máy chủ). Điểm yếu đã biết: nếu trang bị chèn mã độc (XSS), token có thể bị đọc – vì vậy access token ngắn hạn và refresh token xoay vòng.

## 4. API (`/api/auth/...`)

| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/config` | Máy chủ bật những gì (Google, email, tài khoản thử) |
| POST | `/register`, `/verify-email`, `/resend-code` | Đăng ký và xác thực email |
| POST | `/login`, `/2fa/login`, `/google` | Đăng nhập |
| POST | `/refresh`, `/logout`, `/logout-all` | Phiên |
| GET / DELETE | `/sessions`, `/sessions/{id}` | Thiết bị |
| POST | `/forgot-password`, `/reset-password`, `/change-password` | Mật khẩu |
| GET / PATCH | `/me` | Hồ sơ |
| POST | `/change-email`, `/change-email/confirm` | Đổi email |
| POST | `/2fa/setup`, `/2fa/enable`, `/2fa/disable`, `/2fa/backup-codes` | Xác thực hai lớp |
| POST | `/google/link`, `/google/unlink` | Liên kết Google |
| POST | `/me/delete` | Xóa tài khoản |

Chi tiết tham số: mở `http://localhost:8000/docs` khi backend đang chạy.

## 5. Nâng cấp cơ sở dữ liệu cũ

Khi khởi động, backend tự thêm các cột và bảng mới (`auth_sessions`, `otp_codes`) vào cơ sở dữ liệu có sẵn; tài khoản tạo từ trước được đánh dấu đã xác thực. Với Docker/PostgreSQL: `alembic upgrade head` (migration `0002_accounts`).

## 6. Chưa có

| Hạng mục | Cần gì |
|---|---|
| Mã OTP qua SMS / Zalo | Hợp đồng với nhà cung cấp SMS brandname hoặc Zalo ZNS (có phí theo tin) |
| Đăng nhập với Apple | Tài khoản Apple Developer (99 USD/năm) |
| Passkey / Face ID | Thêm WebAuthn ở cả máy chủ và giao diện |
| Thanh toán gói Pro | Cổng thanh toán (VNPay, MoMo...) + pháp nhân; hiện gói do quản trị viên gán tay và **chưa giới hạn tính năng theo gói** |
| So sánh với AIStockTrader | Không tìm thấy trang đăng nhập của ứng dụng này khi khảo sát (tên miền không phân giải được); màn hình được làm theo Finbox và thông lệ chung |

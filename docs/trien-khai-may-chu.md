# Máy chủ API cho bản cài trên điện thoại

Bản cài trên iPhone (GitHub Pages) chỉ là giao diện. Tài khoản, dữ liệu và phân tích nằm ở **máy chủ API** (thư mục `backend/`). Máy chủ phải có địa chỉ **HTTPS** thì điện thoại mới kết nối được.

Có hai cách miễn phí. Cách 1 nhanh nhất để thử; cách 2 để dùng lâu dài.

| | Cách 1 – Máy tính của bạn + đường hầm | Cách 2 – Render + Neon |
|---|---|---|
| Chi phí | 0 đ | 0 đ (gói miễn phí) |
| Cần đăng ký | Không | Tài khoản Render và Neon |
| Hoạt động khi tắt máy tính | Không | Có |
| Địa chỉ | Đổi mỗi lần chạy lại | Cố định |
| Tốc độ | Nhanh | Máy chủ "ngủ" khi không ai dùng; lần mở đầu chờ khoảng 1 phút |

## Việc bắt buộc trước khi mở máy chủ ra Internet

Sửa `backend/.env`:

```ini
ENVIRONMENT=production
JWT_SECRET=<chuỗi ngẫu nhiên ≥ 32 ký tự>
CORS_ORIGINS=*
ADMIN_EMAILS=<email của bạn>
```

- Tạo khóa: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
- `ENVIRONMENT=production` **tắt hai tài khoản thử** `demo@`/`admin@stockvision.local` (mật khẩu của chúng nằm công khai trong mã nguồn) và không còn trả mã xác thực ra màn hình. Máy chủ từ chối khởi động nếu `JWT_SECRET` còn là giá trị mặc định.
- `ADMIN_EMAILS`: đăng ký bằng email này sẽ tự có quyền quản trị.
- Chưa cấu hình SMTP thì đăng ký **không cần xác thực email** và "Quên mật khẩu" không dùng được (quản trị viên cấp mật khẩu tạm trong *Cài đặt → Quản trị*). Cấu hình SMTP: xem [tai-khoan.md](tai-khoan.md).

> Hai tài khoản thử đã có sẵn trong `stockvision.db` trên máy bạn từ lúc chạy thử. Khi khởi động ở chế độ `production`, máy chủ **tự khóa** chúng nếu vẫn còn mật khẩu mặc định (nhật ký ghi dòng "Đã khóa tài khoản thử..."). Vì vậy đừng mở máy chủ ra Internet khi còn `ENVIRONMENT=development`.

## Cách 1 – Máy tính của bạn + Cloudflare Tunnel

1. Cài công cụ đường hầm (một lần): `winget install Cloudflare.cloudflared`
2. Chạy backend như bình thường (cổng 8000).
3. Mở một cửa sổ PowerShell khác:

   ```powershell
   cloudflared tunnel --url http://localhost:8000
   ```
4. Chép địa chỉ `https://<ten-ngau-nhien>.trycloudflare.com` mà lệnh in ra, dán vào ô **Máy chủ** trong ứng dụng trên điện thoại.

Lưu ý: địa chỉ đổi mỗi lần chạy lại lệnh; máy tính phải bật và không ngủ. Muốn địa chỉ cố định cần tài khoản Cloudflare và một tên miền.

## Cách 2 – Render (máy chủ) + Neon (cơ sở dữ liệu)

Kho đã có sẵn `render.yaml` (Render Blueprint).

1. **Neon** – https://neon.tech: tạo project (chọn vùng Singapore), chép *connection string* dạng `postgresql://user:password@host/db?sslmode=require`.
2. **Render** – https://dashboard.render.com: *New* → *Blueprint* → chọn kho GitHub `stockvision-ai`. Render đọc `render.yaml` và hỏi các giá trị còn thiếu:
   - `DATABASE_URL`: chuỗi kết nối Neon ở bước 1
   - `ADMIN_EMAILS`: email của bạn
   - `SMTP_*`, `GOOGLE_CLIENT_ID`: bỏ trống nếu chưa dùng
   - `JWT_SECRET` do Render tự sinh.
3. Chờ build xong (5–10 phút lần đầu). Địa chỉ máy chủ có dạng `https://stockvision-api-xxxx.onrender.com`; mở `<địa chỉ>/api/health` để kiểm tra.
4. Gắn địa chỉ này vào ứng dụng: nhập trong ô **Máy chủ**, hoặc đặt biến `API_URL` của kho GitHub rồi chạy lại workflow (xem [cai-tren-iphone.md](cai-tren-iphone.md)).

Các thiết lập trong `render.yaml` và lý do:

| Biến | Giá trị | Lý do |
|---|---|---|
| `STARTUP_BLOCKING` | `false` | Mở cổng ngay để Render không báo quá thời gian; đồng bộ và tính toán chạy nền |
| `TRUST_PROXY` | `true` | Lấy IP thật của người dùng (hiển thị ở mục Thiết bị, giới hạn tần suất) |
| `DEMO_YEARS` | `2` | Giảm RAM. Đo trên máy phát triển với 3 năm dữ liệu: đỉnh khoảng 270 MB, ổn định khoảng 90 MB |
| `CORS_ORIGINS` | `*` | An toàn vì xác thực bằng header `Authorization`, không dùng cookie. Có thể thu hẹp thành `https://<tai-khoan>.github.io` |

Giới hạn của gói miễn phí (tại thời điểm viết – kiểm tra lại trang giá của từng dịch vụ): Render tắt máy chủ sau khoảng 15 phút không có truy cập và khởi động lại ở yêu cầu kế tiếp; Neon giới hạn dung lượng lưu trữ.

**Chưa kiểm thử:** `render.yaml` và `backend/Dockerfile` viết theo tài liệu của Render nhưng chưa chạy thử trên Render thật (máy phát triển không có Docker, và cần tài khoản của bạn). Nếu build lỗi, gửi lại nhật ký build để sửa.

## VPS riêng

Xem [trien-khai-vps.md](trien-khai-vps.md) (Docker Compose + Nginx + chứng chỉ HTTPS).

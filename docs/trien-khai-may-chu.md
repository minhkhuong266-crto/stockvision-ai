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

Với cách 1, script `scripts\start-public-server.ps1` tự làm phần này. Với cách khác, sửa `backend/.env`:

```ini
ENVIRONMENT=production
JWT_SECRET=<chuỗi ngẫu nhiên ≥ 32 ký tự>
CORS_ORIGINS=*
ADMIN_EMAILS=<email của bạn>
```

- Tạo khóa: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
- `ENVIRONMENT=production` **tắt hai tài khoản thử** `demo@`/`admin@stockvision.local` (mật khẩu của chúng nằm công khai trong mã nguồn) và không còn trả mã xác thực ra màn hình. Máy chủ từ chối khởi động nếu `JWT_SECRET` còn là giá trị mặc định.
- `ADMIN_EMAILS`: tài khoản dùng email này tự có quyền quản trị **sau khi email được xác thực** (mã gửi qua SMTP, hoặc đăng nhập Google). Chưa có SMTP thì email không xác thực được nên biến này chưa có tác dụng – nếu không, ai đăng ký trước bằng email đó sẽ chiếm quyền. Khi đó cấp quyền ngay trên máy chủ: `python -m app.manage make-admin <email>` (cách 1: `start-public-server.cmd -Admin <email>`).
- Chưa cấu hình SMTP thì đăng ký **không cần xác thực email** và "Quên mật khẩu" không dùng được (quản trị viên cấp mật khẩu tạm trong *Cài đặt → Quản trị*). Cấu hình SMTP: xem [tai-khoan.md](tai-khoan.md).

> Hai tài khoản thử đã có sẵn trong `stockvision.db` trên máy bạn từ lúc chạy thử. Khi khởi động ở chế độ `production`, máy chủ **tự khóa** chúng nếu vẫn còn mật khẩu mặc định (nhật ký ghi dòng "Đã khóa tài khoản thử..."). Vì vậy đừng mở máy chủ ra Internet khi còn `ENVIRONMENT=development`.

## Cách 1 – Máy tính của bạn + Cloudflare Tunnel

1. Cài công cụ đường hầm (một lần): `winget install Cloudflare.cloudflared`
2. **Bấm đúp `scripts\start-public-server.cmd`** (hoặc chạy `.\scripts\start-public-server.ps1` trong PowerShell). Script tự làm hết phần "việc bắt buộc" ở trên:
   - lần đầu tạo `backend\.env.production`: `ENVIRONMENT=production`, `JWT_SECRET` ngẫu nhiên, cơ sở dữ liệu riêng `data\stockvision-prod.db` (không đụng tới bản chạy thử), không tạo tài khoản thử;
   - chạy máy chủ API ở cổng **8010** (chỉ nghe trên `127.0.0.1`, bên ngoài chỉ vào được qua đường hầm);
   - mở đường hầm Cloudflare, kiểm tra rồi in **địa chỉ máy chủ** dạng `https://<bon-tu-ngau-nhien>.trycloudflare.com`;
   - giữ máy không ngủ trong lúc chạy. Nhật ký nằm ở `data\logs\`.
3. Nhập địa chỉ đó vào ô **Máy chủ** trong ứng dụng trên điện thoại (không cần gõ `https://`).
4. Dừng máy chủ: bấm `Ctrl+C` hoặc đóng cửa sổ.

Tùy chọn của script:

| Lệnh | Tác dụng |
|---|---|
| `start-public-server.cmd -Publish` | Sau khi có địa chỉ, **gắn luôn vào ứng dụng trên GitHub Pages** (đặt biến `API_URL` của kho rồi chạy lại workflow, mất 1–2 phút). Người dùng không phải nhập địa chỉ; nhưng ai mở link ứng dụng cũng kết nối được tới máy chủ trên máy bạn. Cần GitHub CLI (`gh`) đã đăng nhập. |
| *(tự động)* dòng `PUBLISH_API_URL=true` trong `backend\.env.production` | Lần nào chạy script – kể cả bấm đúp tệp `.cmd` – cũng làm như `-Publish`. |
| `start-public-server.cmd -Admin ban@example.com` | Cấp quyền quản trị cho tài khoản **đã đăng ký** bằng email đó rồi thoát (chạy được cả khi máy chủ đang mở ở cửa sổ khác). |
| `start-public-server.cmd -Port 8020` | Đổi cổng. |

Lưu ý:
- **Địa chỉ đổi mỗi lần chạy lại script** – phải nhập lại trong ứng dụng (hoặc dùng `-Publish`). Khi dùng `-Publish`, ứng dụng đã cài tự nhận địa chỉ mới ở lần mở kế tiếp sau khi GitHub build xong (1–2 phút); địa chỉ từng nhập tay trước đó tự bị bỏ. Muốn địa chỉ cố định cần tài khoản Cloudflare và một tên miền, hoặc dùng cách 2.
- Máy tính phải bật và có mạng; gập màn hình laptop vẫn có thể làm máy ngủ.
- Các biến không có trong `.env.production` (SMTP, Google, nguồn dữ liệu...) lấy từ `backend\.env`.
- **Dữ liệu thật**: thêm `DATA_PROVIDER=public` vào `.env.production` (xem [ket-noi-du-lieu-thuc.md](ket-noi-du-lieu-thuc.md)). Script chờ máy chủ nạp xong dữ liệu rồi mới mở đường hầm – lần đầu khoảng 3 phút. Sau đó máy chủ tự nạp phiên mới mỗi ngày sau giờ đóng cửa, không cần chạy lại.
- **Đóng đăng ký**: nguồn công khai chỉ nên dùng cá nhân, mà link ứng dụng thì ai cũng mở được → sau khi bạn đã có tài khoản, thêm `ALLOW_REGISTRATION=false` vào `.env.production` và chạy lại script.
- Sao lưu: tài khoản và dữ liệu người dùng nằm trong `data\stockvision-prod.db`.

Đã kiểm thử ngày 25/12/2026 trên máy phát triển: qua địa chỉ đường hầm, vòng đăng ký → đăng nhập → xem dữ liệu → xóa tài khoản chạy đúng; tài khoản thử mặc định bị từ chối; IP ghi nhận là IP thật của người dùng; mở link GitHub Pages bằng Edge và trỏ vào địa chỉ đường hầm thì trang tổng quan, đăng nhập và trang cổ phiếu tải được dữ liệu, không có lỗi CORS. Cùng ngày, người dùng đăng ký được tài khoản từ iPhone thật qua link GitHub Pages (máy chủ ghi nhận phiên từ iPhone, IP công khai). Chưa thử: khởi động lại máy chủ rồi để ứng dụng trên iPhone tự nhận địa chỉ mới.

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

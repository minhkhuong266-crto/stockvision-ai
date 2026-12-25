# Triển khai lên VPS (Ubuntu 22.04/24.04, Docker)

## 1. Chuẩn bị máy chủ
- Cấu hình tối thiểu: 2 vCPU, 4 GB RAM, 40 GB SSD (DEMO 3 năm × 70 mã chạy thoải mái; dữ liệu thật toàn sàn ~1.700 mã cần 8 GB RAM).
- Cài Docker + Compose:
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER && newgrp docker
```
- Mở cổng 80/443 (tường lửa `ufw allow 80,443/tcp`), **không** mở 8000/5433 ra ngoài.

## 2. Đưa mã nguồn lên và cấu hình
```bash
git clone <kho của bạn> stockvision-ai && cd stockvision-ai   # hoặc scp thư mục
cp .env.example .env
nano .env
```
Bắt buộc sửa:
```
JWT_SECRET=<chuỗi ngẫu nhiên dài ≥ 32 ký tự: openssl rand -hex 32>
POSTGRES_PASSWORD=<mật khẩu mạnh>
NEXT_PUBLIC_API_URL=https://api.ten-mien.vn
CORS_ORIGINS=https://app.ten-mien.vn
ENVIRONMENT=production
```
(`NEXT_PUBLIC_API_URL` được nướng vào bản dựng frontend; đổi giá trị thì phải `docker compose build frontend` lại.)

## 3. Khởi chạy
```bash
docker compose up -d --build
docker compose logs -f backend      # chờ dòng "Sẵn sàng"
```
Lần đầu backend chạy `alembic upgrade head` (tạo 20 bảng, biến `price_bars` thành hypertable TimescaleDB nếu extension có) rồi đồng bộ dữ liệu.

## 4. HTTPS với Caddy (khuyên dùng, tự xin chứng chỉ Let's Encrypt)
```bash
sudo apt install -y caddy
sudo nano /etc/caddy/Caddyfile
```
```
app.ten-mien.vn {
    reverse_proxy localhost:3000
}
api.ten-mien.vn {
    reverse_proxy localhost:8000
}
```
`sudo systemctl reload caddy`. Trỏ bản ghi DNS A của hai tên miền về IP VPS. WebSocket `/ws/quotes` đi qua Caddy không cần cấu hình thêm.

Nếu dùng Nginx: thêm `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";` cho `/ws/`.

## 5. Vận hành
| Việc | Lệnh |
|---|---|
| Xem trạng thái | `docker compose ps`, `curl -s localhost:8000/api/health` |
| Cập nhật phiên bản | `git pull && docker compose up -d --build` |
| Sao lưu | `./scripts/backup.sh /var/backups/svai` (đặt cron hàng đêm, xem `sao-luu-phuc-hoi.md`) |
| Đổi mật khẩu tài khoản thử nghiệm | đăng nhập → Cài đặt → Tài khoản, hoặc xóa người dùng và tạo mới |
| Tắt đăng ký công khai | hiện chưa có cờ; chặn `POST /api/auth/register` ở reverse proxy nếu dùng riêng |

## 6. Xử lý sự cố
- **Backend khởi động lâu / healthcheck fail**: lần đầu tính toán có thể mất > 1 phút trên VPS yếu; `start_period` của healthcheck là 120 giây, có thể tăng trong `backend/Dockerfile`.
- **`create_hypertable` lỗi**: ảnh `timescale/timescaledb` phải khởi tạo volume mới (extension được bật trong `db/init/01-extensions.sql`). Nếu volume cũ không có extension, migration bỏ qua bước hypertable và vẫn chạy bình thường.
- **Frontend gọi sai API**: kiểm tra `NEXT_PUBLIC_API_URL` lúc build (`docker compose build --no-cache frontend`).
- **CORS**: `CORS_ORIGINS` phải khớp chính xác scheme + tên miền của frontend.
- **Hết bộ nhớ**: giảm `DEMO_YEARS` hoặc vũ trụ mã; backend giữ toàn bộ DataFrame trong RAM.

> Lưu ý: cấu hình Docker trong bản này được viết nhưng chưa chạy thử vì máy phát triển không có Docker (xem PROGRESS.md). Khi triển khai lần đầu nên theo dõi `docker compose logs -f` và báo lỗi cụ thể để chỉnh.

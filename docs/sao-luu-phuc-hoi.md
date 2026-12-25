# Sao lưu và phục hồi

Dữ liệu cần giữ: **CSDL** (người dùng, danh mục, giao dịch, nhật ký, cảnh báo, tín hiệu, lịch sử xếp hạng, cấu hình trọng số) và **file `.env`** (khóa). Dữ liệu giá có thể tải lại từ nguồn, nhưng vẫn nằm trong CSDL nên cùng được sao lưu.

## A. Chạy cục bộ bằng SQLite (Windows)
- Sao lưu: `.\scripts\backup-windows.ps1 D:\Backup\svai` → tạo `stockvision-YYYYMMDD-HHMMSS.db` (dùng API `.backup` của SQLite nên an toàn kể cả khi backend đang chạy) và bản sao `.env`. Giữ 14 bản gần nhất.
- Lịch tự động: Task Scheduler → tác vụ hằng ngày 18:00 chạy `powershell -File <đường dẫn>\scripts\backup-windows.ps1 D:\Backup\svai`.
- Phục hồi: dừng backend, sao chép file `.db` đã sao lưu đè lên `backend\stockvision.db`, khởi động lại.

## B. Docker (PostgreSQL/TimescaleDB)
- Sao lưu: `./scripts/backup.sh /var/backups/svai` (pg_dump định dạng custom, nén). Cron hằng đêm:
```
0 18 * * * cd /opt/stockvision-ai && ./scripts/backup.sh /var/backups/svai >> /var/log/svai-backup.log 2>&1
```
- Phục hồi: `./scripts/restore.sh /var/backups/svai/svai-db-20261224-180000.dump` (khôi phục vào CSDL tạm rồi đổi tên, nên nếu lỗi giữa chừng CSDL cũ vẫn nguyên).
- Sao lưu ngoài máy chủ: đồng bộ thư mục backup lên S3/Backblaze/Google Drive bằng `rclone copy /var/backups/svai remote:svai-backups`.

## C. Di chuyển SQLite → PostgreSQL
1. Chạy Docker để tạo lược đồ (`alembic upgrade head`).
2. Dùng `pgloader` hoặc script pandas: đọc từng bảng SQLite (`pd.read_sql_table`) và `to_sql(if_exists="append")` vào PostgreSQL theo thứ tự `users → instruments → price_bars → fundamentals → ... → audit_logs`.
3. Khởi động backend trỏ `DATABASE_URL` mới; hệ thống tính toán lại toàn bộ phân tích từ dữ liệu giá đã có.

## D. Kiểm tra bản sao lưu
Mỗi tháng phục hồi thử vào một CSDL tạm (`${POSTGRES_DB}_restore`) và chạy `pytest` trỏ vào CSDL đó để chắc chắn bản sao lưu dùng được.

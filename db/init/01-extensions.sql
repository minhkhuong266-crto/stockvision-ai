-- Chạy một lần khi khởi tạo volume PostgreSQL (docker-entrypoint-initdb.d)
CREATE EXTENSION IF NOT EXISTS timescaledb;
-- pgvector dùng cho tìm kiếm ngữ nghĩa tin tức/ghi nhớ trợ lý AI (tùy chọn; ảnh timescaledb-ha mới có sẵn pgvector)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pgvector chưa có trong ảnh này – bỏ qua (không bắt buộc).';
END $$;

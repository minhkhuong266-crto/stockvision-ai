#!/usr/bin/env bash
# Phục hồi CSDL từ bản sao lưu pg_dump -Fc. Dùng: ./scripts/restore.sh backups/svai-db-YYYYmmdd-HHMMSS.dump
set -euo pipefail
FILE="${1:?Cần đường dẫn file .dump}"
source .env 2>/dev/null || true
U="${POSTGRES_USER:-stockvision}"; D="${POSTGRES_DB:-stockvision}"
docker compose stop backend
docker compose exec -T db psql -U "$U" -d postgres -c "DROP DATABASE IF EXISTS ${D}_restore;" -c "CREATE DATABASE ${D}_restore;"
docker compose exec -T db pg_restore -U "$U" -d "${D}_restore" --no-owner < "$FILE"
docker compose exec -T db psql -U "$U" -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${D}';" \
  -c "DROP DATABASE ${D};" -c "ALTER DATABASE ${D}_restore RENAME TO ${D};"
docker compose start backend
echo "Đã phục hồi từ $FILE"

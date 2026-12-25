#!/usr/bin/env bash
# Sao lưu CSDL PostgreSQL (Docker) + file cấu hình. Dùng: ./scripts/backup.sh [thư_mục_đích]
set -euo pipefail
DEST="${1:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
source .env 2>/dev/null || true
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-stockvision}" -d "${POSTGRES_DB:-stockvision}" -Fc > "$DEST/svai-db-$STAMP.dump"
cp .env "$DEST/env-$STAMP.bak"
# Giữ 14 bản gần nhất
ls -1t "$DEST"/svai-db-*.dump | tail -n +15 | xargs -r rm -f
echo "Đã sao lưu: $DEST/svai-db-$STAMP.dump"

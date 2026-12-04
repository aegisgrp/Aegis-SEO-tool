#!/usr/bin/env bash
# Cập nhật bản chạy trên VPS từ mã nguồn trên máy (không gửi .env hay service account).
# Dùng: bash scripts/deploy.sh   (biến môi trường VPS_HOST, VPS_KEY nếu khác mặc định)
set -euo pipefail
HOST="${VPS_HOST:-ubuntu@148.113.156.191}"
KEY="${VPS_KEY:-$HOME/.ssh/javis_vps}"
DIR=/opt/seo-workbench
TMP="$(mktemp -d)"
cd "$(dirname "$0")/.."

git ls-files -z -co --exclude-standard | tar --null -T - -czf "$TMP/app.tgz"
scp -i "$KEY" -o BatchMode=yes "$TMP/app.tgz" "$HOST:$DIR/app.tgz"
ssh -i "$KEY" -o BatchMode=yes "$HOST" "cd $DIR && tar -xzf app.tgz && rm app.tgz && docker compose -f docker-compose.prod.yml up -d --build web worker && docker image prune -f >/dev/null && docker compose -f docker-compose.prod.yml ps"
rm -rf "$TMP"

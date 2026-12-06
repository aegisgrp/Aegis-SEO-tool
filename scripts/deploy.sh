#!/usr/bin/env bash
# Cập nhật bản chạy trên VPS từ mã nguồn trên máy (không gửi .env hay service account).
# Dùng: bash scripts/deploy.sh   (biến môi trường VPS_HOST, VPS_KEY nếu khác mặc định)
set -euo pipefail
HOST="${VPS_HOST:-ubuntu@148.113.156.191}"
KEY="${VPS_KEY:-$HOME/.ssh/javis_vps}"
DIR=/opt/seo-workbench
TMP="$(mktemp -d)"
cd "$(dirname "$0")/.."

# Danh sách file của lần deploy này. Trên VPS, file có trong danh sách lần trước mà không còn trong lần này thì bị xóa,
# để file đã gỡ khỏi mã nguồn không nằm lại và làm hỏng bước build. File không do script này gửi lên (.env, service account) không bao giờ bị đụng tới.
git -c core.quotepath=false ls-files -co --exclude-standard | LC_ALL=C sort > "$TMP/.deploy-manifest"
git ls-files -z -co --exclude-standard | tar --null -T - -czf "$TMP/app.tgz"
scp -i "$KEY" -o BatchMode=yes "$TMP/app.tgz" "$HOST:$DIR/app.tgz"
scp -i "$KEY" -o BatchMode=yes "$TMP/.deploy-manifest" "$HOST:$DIR/.deploy-manifest.new"
ssh -i "$KEY" -o BatchMode=yes "$HOST" "cd $DIR \
  && if [ -f .deploy-manifest ]; then LC_ALL=C comm -23 .deploy-manifest .deploy-manifest.new | while IFS= read -r f; do case \"\$f\" in /*|*..*|.env|service-account.json) ;; *) rm -f -- \"\$f\" && echo \"Đã xóa file cũ: \$f\" ;; esac; done; fi \
  && tar -xzf app.tgz && rm app.tgz && mv .deploy-manifest.new .deploy-manifest \
  && docker compose -f docker-compose.prod.yml up -d --build web worker && docker image prune -f >/dev/null && docker compose -f docker-compose.prod.yml ps"
rm -rf "$TMP"

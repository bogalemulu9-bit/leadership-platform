#!/bin/sh
# Restore a backup made by deploy/backup.sh (on the server, in /opt/blp):
#   sh database/restore.sh backups/blp-2026-12-17.dump backups/storage-2026-12-17.tgz
# It stops the app, replaces the database and the uploaded files, and starts the app again.
set -e
cd "$(dirname "$0")/.."
DUMP="$1"; FILES="${2:-}"
[ -f "$DUMP" ] || { echo "Give the .dump file to restore"; exit 1; }
printf 'This replaces ALL data with %s. Type RESTORE to continue: ' "$DUMP"; read -r ok; [ "$ok" = "RESTORE" ] || exit 1
docker compose stop api
docker compose exec -T db pg_restore -U postgres -d blp --clean --if-exists --no-owner --role=blp_app < "$DUMP"
if [ -n "$FILES" ]; then
  tmp=$(mktemp -d); tar xzf "$FILES" -C "$tmp"
  docker compose cp "$tmp"/storage-*/. api:/app/storage/
  rm -rf "$tmp"
fi
docker compose start api
sh deploy/smoke.sh

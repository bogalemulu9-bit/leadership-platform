#!/bin/bash
# Daily backup: database dump + uploaded files. Keeps 30 days.
# Add to cron:  0 2 * * * /opt/blp/deploy/backup.sh >> /opt/blp/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
DAY=$(date +%F)
DUMP="backups/blp-$DAY.dump"
docker compose exec -T db pg_dump -U postgres -d blp -Fc > "$DUMP"
[ -s "$DUMP" ] || { echo "ERROR: pg_dump produced an empty file"; rm -f "$DUMP"; exit 1; }
docker compose cp api:/app/storage "backups/storage-$DAY"
tar czf "backups/storage-$DAY.tgz" -C backups "storage-$DAY" && rm -rf "backups/storage-$DAY"
find backups -name 'blp-*.dump' -mtime +30 -delete
find backups -name 'storage-*.tgz' -mtime +30 -delete
echo "Backup done: $DAY"

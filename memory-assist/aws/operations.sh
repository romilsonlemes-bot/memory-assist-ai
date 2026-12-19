#!/usr/bin/env bash
set -euo pipefail
set -a
source /etc/memory-assist/host.env
source /etc/memory-assist/production.env
set +a
metric() {
  aws cloudwatch put-metric-data --namespace MemoryAssist --metric-name "$1" \
    --dimensions "Stack=$STACK" --value "$2"
}
case "${1:-}" in
  monitor)
    healthy=0
    if curl -fsS --max-time 10 "https://$DOMAIN/api/health" | jq -e '.database=="connected"' >/dev/null; then
      healthy=1
    fi
    metric Healthy "$healthy"
    test "$healthy" = 1
    ;;
  backup)
    docker compose -f compose.production.yml exec -T db psql -X -U postgres -d memory_assist \
      -v ON_ERROR_STOP=1 <database/maintenance.sql
    archive=$(COMPOSE_BACKUP=1 ./scripts/backup.sh)
    aws s3 cp "$archive" "s3://$BUCKET/backups/$(basename "$archive")" --only-show-errors
    metric BackupSuccess 1
    find "$BACKUP_DIR" -type f -name 'memory-*.dump.gpg' -mtime +3 -delete
    ;;
  *) exit 2 ;;
esac

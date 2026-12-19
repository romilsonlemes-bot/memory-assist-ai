#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Read trusted host configuration, never repository or workflow secrets.
set -a
source "${MEMORY_ENV:-/etc/memory-assist/production.env}"
set +a
compose=(docker compose -f compose.production.yml)
"${compose[@]}" config --quiet
"${compose[@]}" build app
if [[ -n "$("${compose[@]}" ps --status running -q db)" ]]; then
  COMPOSE_BACKUP=1 ./scripts/backup.sh
fi
"${compose[@]}" up -d --wait --wait-timeout 180
curl --fail --silent --show-error --retry 5 --retry-all-errors --max-time 10 "https://$DOMAIN/api/health"

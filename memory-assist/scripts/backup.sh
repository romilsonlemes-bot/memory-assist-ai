#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Choose a private backup directory}" "${BACKUP_RECIPIENT:?Set the GPG recipient fingerprint}"
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/memory-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump.gpg"
trap 'rm -f "$file.partial"' EXIT
dump=(pg_dump --format=custom --no-owner --no-acl)
if [[ "${COMPOSE_BACKUP:-}" == 1 ]]; then
  dump=(docker compose -f compose.production.yml exec -T db "${dump[@]}" -U postgres -d memory_assist)
fi
"${dump[@]}" --exclude-table-data=account_sessions --exclude-table-data=email_codes \
  --exclude-table-data=assisted_user_tokens --exclude-table-data=caregiver_codes \
  --exclude-table-data=request_limits |
  gpg --batch --trust-model always --encrypt --recipient "$BACKUP_RECIPIENT" --output "$file.partial"
mv "$file.partial" "$file"
echo "$file"

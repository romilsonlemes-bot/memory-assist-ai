#!/usr/bin/env bash
set -euo pipefail
umask 077
source /etc/memory-assist/host.env
export AWS_DEFAULT_REGION
secret=$(aws secretsmanager get-secret-value --secret-id "$SECRET_ARN" --query SecretString --output text)
config=$(mktemp /etc/memory-assist/env.XXXXXX)
trap 'rm -f "$config"' EXIT
{
  printf 'DOMAIN=%q\nBACKUP_DIR=/var/lib/memory-backups\n' "$DOMAIN"
  for key in ADMIN_DB_PASSWORD APP_DB_PASSWORD SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD MAIL_FROM BACKUP_RECIPIENT; do
    value=$(jq -er --arg key "$key" '.[$key] | strings | select(length>0)' <<< "$secret")
    printf '%s=%q\n' "$key" "$value"
  done
} > "$config"
jq -er '.BACKUP_PUBLIC_KEY' <<< "$secret" | gpg --batch --import
unset secret
source "$config"
gpg --list-keys "$BACKUP_RECIPIENT" >/dev/null
MEMORY_ENV="$config" ./scripts/deploy.sh
mv "$config" /etc/memory-assist/production.env
ln -sfn "$PWD" /opt/memory/current
for task in monitor backup; do
  schedule='*:0/5'
  if [[ "$task" == backup ]]; then schedule='*-*-* 02:10:00'; fi
  cat > "/etc/systemd/system/memory-$task.service" <<UNIT
[Unit]
Description=Memory Assist $task
After=docker.service network-online.target
[Service]
Type=oneshot
WorkingDirectory=/opt/memory/current
ExecStart=/bin/bash aws/operations.sh $task
UNIT
  cat > "/etc/systemd/system/memory-$task.timer" <<UNIT
[Unit]
Description=Schedule Memory Assist $task
[Timer]
OnCalendar=$schedule
Persistent=true
[Install]
WantedBy=timers.target
UNIT
done
systemctl daemon-reload
systemctl enable --now memory-monitor.timer memory-backup.timer
bash aws/operations.sh monitor
bash aws/operations.sh backup

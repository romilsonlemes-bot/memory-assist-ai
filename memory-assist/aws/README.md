# AWS deployment and operations

This is a single-host deployment. Caddy, Next.js and PostgreSQL with pgvector share an EC2 instance. Only ports 80 and 443 are exposed. The template uses an encrypted EBS root volume, a private versioned S3 bucket, a Secrets Manager reference, Systems Manager, SNS and CloudWatch. There is no standby database or automatic failover. Plan downtime for host replacement and database recovery.

No application data or credentials are bundled. The production migration creates the schema and a restricted application login and never loads the demo seed. CloudFormation provisions resources separately from the application release. A stack creates billable resources.

## Run the release

1. [Provision AWS and deploy the reviewed revision](PROVISIONING.md). Start here for prerequisites, environment variables, OIDC, SMTP, key custody, secret creation, change-set review, DNS, SNS, SSM and GitHub Actions.
2. [Validate the live release](LIVE-VALIDATION.md). Use this checklist for host, HTTPS, account, caregiver, accessibility, physical camera, monitoring and recovery checks. It includes troubleshooting and a release record.
3. [Rehearse recovery and rollback](#backup-recovery-and-rollback) before sign-off. Keep the previous known good revision and a tested backup available.

## Configuration reference

| Field | Purpose |
| --- | --- |
| ADMIN_DB_PASSWORD | Unique bootstrap password for PostgreSQL |
| APP_DB_PASSWORD | Separate random password for the restricted runtime role |
| SMTP_HOST, SMTP_PORT | SMTP server and port as strings. Use 587 for STARTTLS or 465 for implicit TLS |
| SMTP_USER, SMTP_PASSWORD, MAIL_FROM | SMTP credentials and verified sender |
| BACKUP_PUBLIC_KEY | ASCII-armored public key including its newlines |
| BACKUP_RECIPIENT | Full fingerprint of that key |

Use independent high-entropy database passwords. The host reads the secret at deployment and writes a root-only environment file. Rotating the administrator password requires changing the existing PostgreSQL login too. Initializing a container with a new password does not update an existing database.

## Validate and monitor

- Check `https://YOUR_DOMAIN/api/health`, a fresh signup and verification, reset delivery, and a consented camera test on the intended devices. Test screen reader and local voice availability separately.
- In Session Manager, inspect `systemctl status memory-monitor.timer memory-backup.timer` and `journalctl -u memory-backup.service`. Caddy JSON access logs omit request and response header objects. Keep detailed logs private. Do not enable body or SQL parameter logging.
- To inspect containers as root, change to `/opt/memory/current`, run `set -a; source /etc/memory-assist/production.env; set +a` and then `docker compose -f compose.production.yml ps`. Avoid printing resolved environment configuration.
- The host checks the public health URL every five minutes. Two bad or missing five-minute periods alert through SNS. A daily alarm watches for the backup success metric. The first release can alarm before metrics arrive. Check SSM connectivity, disk space, DNS, service status, logs and the most recent archive after an alert.
- PostgreSQL records change time, operation and subject ID for accounts, sessions, caregiver links, people and memories. This is a change history, not a full actor-attributed access log. Daily maintenance removes expired codes, sessions, tokens, request limits and audit rows older than 90 days. Revisit retention before handling real data.

## Backup, recovery and rollback

The host runs daily maintenance and backup at 02:10 host time. GPG encrypts the custom-format dump before writing it. The job uploads it to the backups prefix and prunes local files older than three full days after successful upload. S3 expires current backup versions after 30 days and noncurrent versions after another day. Release archives expire after 14 days. Active sessions, temporary credentials, bearer tokens and throttle buckets are omitted. Account password hashes, photos, enrolled descriptors, audit records and memories are sensitive even in a backup.

Run `bash aws/operations.sh backup` as root in the current release directory for an immediate backup. Check the object exists with an authorized recovery identity. The host's application policy does not grant read access to backups.

On an isolated recovery machine with the GPG private key, PostgreSQL 16 tools and pgvector installed, set PGHOST, PGPORT, PGUSER and related authentication settings for a recovery cluster. Use an administrator able to create databases and extensions.

```bash
# Set BUCKET to ReleaseBucket and ARCHIVE to the filename without the backups/ prefix.
# Run in memory-assist on the isolated recovery machine.
umask 077
aws s3 cp "s3://$BUCKET/backups/$ARCHIVE" "./$ARCHIVE"
./scripts/restore.sh "./$ARCHIVE" restore_validation
psql -X -v ON_ERROR_STOP=1 -d restore_validation <<'SQL'
SELECT count(*) AS people, count(photo) AS photos FROM people;
SELECT count(*) AS approved_memories FROM memories WHERE status='approved';
SELECT extversion FROM pg_extension WHERE extname='vector';
SELECT (SELECT count(*) FROM account_sessions) +
       (SELECT count(*) FROM email_codes) +
       (SELECT count(*) FROM caregiver_codes) +
       (SELECT count(*) FROM assisted_user_tokens) +
       (SELECT count(*) FROM request_limits) AS expected_zero;
SQL
```

The restore script refuses existing database names. Test matching, approved visibility and account isolation before cutover. Reconcile deletions since the archive, including withdrawn biometric consent. Stop writes, take a final backup, restore into a clean replacement cluster, apply database/deploy.sql with the runtime password, then switch traffic after validation. Do not restore over live data. Run a recovery drill after schema changes and before relying on the schedule.

For an application rollback, revert the affected commits on main and dispatch the reviewed revision. Check schema compatibility first. A host replacement starts with a new volume. Back up and rehearse recovery before changes that replace the instance, including AMI updates. Review retained buckets, volumes and any retained instances explicitly when retiring the environment.

## Release boundaries

The local smoke test exercises 100 anonymous health and session reads with concurrency five. It does not establish capacity for production users. Validate realistic traffic, SMTP quotas, storage growth and recognition performance in staging. Review deployment permissions, data processing consent, incident response, retention and accessibility with the organization before public release.

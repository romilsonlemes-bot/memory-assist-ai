# Live validation and release decision

Use after [provisioning and release](PROVISIONING.md). Run the full checklist in staging first, then repeat non-disruptive checks on the live hostname. Use dedicated test accounts, controlled inboxes and synthetic memories. Obtain permission before any photo or camera test. Never use the live database for the automated test suite or a restore drill.

Record pass, fail or blocked for each section. A blocked check is not a pass. Keep only redacted results, timestamps and release identifiers. Do not attach tokens, codes, email addresses, request bodies, screenshots of people, images, embeddings, database dumps or resolved configuration.

## 1. Confirm the deployed revision and database

From the workstation, reuse the variables and `stack_output` helper in the [provisioning guide](PROVISIONING.md). Reopen Session Manager with `aws ssm start-session --target "$INSTANCE_ID"`. In the host shell run the following commands.

```bash
sudo -i
cd /opt/memory/current
readlink -f /opt/memory/current
set -a
source /etc/memory-assist/host.env
source /etc/memory-assist/production.env
set +a
compose=(docker compose -f compose.production.yml)
"${compose[@]}" config --quiet
"${compose[@]}" ps -a
"${compose[@]}" exec -T db psql -X -v ON_ERROR_STOP=1 -U postgres -d memory_assist <<'SQL'
SELECT extversion FROM pg_extension WHERE extname='vector';
SELECT rolname, rolsuper, rolcreatedb, rolcreaterole
FROM pg_roles WHERE rolname='memory_app';
SELECT to_regclass('public.accounts'), to_regclass('public.email_codes'),
       to_regclass('public.audit_events'), to_regclass('public.caregiver_links');
SELECT column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name='people' AND column_name LIKE 'face_%';
SELECT count(*) AS demo_profiles FROM assisted_users
WHERE id='00000000-0000-4000-8000-000000000201';
SQL
```

- [ ] The release directory starts with the expected Git SHA. Compare the app container's deployed revision directory and Compose project with the workflow run if an install failed midway.
- [ ] Database and app are healthy, edge is running and migration exited 0. Only edge publishes host ports. The current directory and timers exist only after successful installation.
- [ ] pgvector is installed, the runtime role has three false flags, all four relations and three face columns exist, and a fresh production database has zero demo profiles.
- [ ] Confirm sufficient disk space and a healthy restart count. Check only necessary log excerpts privately. Do not run `docker compose config` without `--quiet`, dump environment variables or copy session logs into tickets.

## 2. Check the public path

On a separate workstation outside the VPC, run these commands against the DNS hostname. Do not use certificate verification bypasses.

```bash
origin="https://$DOMAIN"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "http://$DOMAIN/api/health"
curl -fsS --max-time 10 "$origin/api/health" | jq -e '.status=="healthy" and .database=="connected"'
curl -fsS "$origin/api/account" | jq -e '.account==null and .links==[] and .verificationRequired==true'
curl -fsS -D - -o /dev/null "$origin/" | grep -Ei '^(HTTP/|strict-transport-security:|content-security-policy:|x-frame-options:|permissions-policy:|referrer-policy:|x-content-type-options:)'
for route in people memories photo manage recognition; do
  curl -sS -o /dev/null -w "$route %{http_code}\n" "$origin/api/$route"
done
openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" </dev/null 2>/dev/null |
  openssl x509 -noout -subject -issuer -dates
```

- [ ] HTTP redirects to the same path over HTTPS. HTTPS has a trusted chain and valid hostname, correct issuer and current validity dates. Record the expiry and plan certificate renewal monitoring.
- [ ] The homepage loads without missing JavaScript, styling or blocked resources. Both jq checks return true. Expect HSTS, denied framing, a restrictive camera policy, disabled microphone/geolocation, no-referrer and nosniff.
- [ ] Every protected route returns 401 without a session. Authenticated data responses have no-store caching. Check cookies in browser developer tools without copying their values. The session must be Secure, HttpOnly and SameSite=Lax.
- [ ] Confirm there are no unexpected redirect loops, proxy origin errors or private data in shared logs. A healthy database probe alone does not prove the migrations, SMTP or recognition work.

## 3. Validate the user journey

Use separate browser profiles for assisted user A, caregiver C and unrelated assisted user B. Use distinct test inboxes. Do not repeatedly request codes to force throttling on live mail.

| Check | Action | Expected result |
| --- | --- | --- |
| Registration | Register A, C and B with **Send verification code**. Try an incorrect code once, then the latest correct code. | No account session from the incorrect code. Mail arrives from the configured sender and the correct role signs in. |
| Returning users | For an upgrade, use an unverified staging fixture and sign in with its existing password. | The account must complete verification before private data loads. |
| Sessions | Reload, sign out and reload again. Sign in on two devices as A. | Login survives refresh. A signed-out browser stays signed out. |
| Recovery | Choose **Forgot password?** in a signed-out browser. Request a reset, set a new test password and retry the same code. | Mail arrives, reuse fails, previous sessions lose access on refresh and only the new password works. Verify any pre-existing test API token is revoked. |
| Read permission | C creates a connection code. A grants access. Refresh C's connections. | C sees A as view only. Editing is unavailable. The same code cannot link B. |
| Editing | A selects **Allow editing**. C refreshes and selects **Manage people**. Add a test person with a permitted portrait and a pending memory. | A sees the person after refresh. The pending text is absent. B sees neither record. |
| Review | Approve the memory, edit it, reject it, then approve the revised version. Refresh A after each action. | Only approved text appears. Editing returns it to pending. Search works by name and relationship. |
| Accessibility | Enable **Larger text** and **High contrast**, reload, use keyboard and screen reader, and check phone layout. Start and stop **Read memories aloud**. | Preferences persist if storage is available. Focus is visible. A local English voice reads approved text only. A device without a local voice gives an explanatory message. |
| Permission removal | After camera checks, stop editing access and refresh C. Then unlink and refresh both profiles. | Editing stops immediately on subsequent requests. Unlinking removes future read access. |
| Cleanup | Delete the test accounts through **Delete my account** with the correct password. | Sessions end, test profiles disappear and unrelated accounts remain intact. Backups and minimal audit history have separate retention. |

## 4. Validate recognition on physical devices

Do this before removing the caregiver connection. Use the intended desktop and mobile browsers. Keep manual selection available throughout.

1. With a consenting adult volunteer, check that enrollment requires explicit permission and a suitable photo. Verify a no-face or multiple-face image produces no enrollment. Use only images authorized for this test.
2. Enroll the single-person portrait as A. Check that model manifests and weights load from this origin under `/face-models/`. Verify that C and B cannot use A's saved face.
3. Deny camera permission and confirm the directory stays usable. Allow permission and test **Stop camera**, switching tabs and leaving the view. Check the camera indicator turns off.
4. Start a new check with permission. Verify the preview stops after **Check face**. An uncertain result should allow manual selection. Decline a suggestion first, then confirm a correct suggestion. Only approved memories should open through this flow after confirmation.
5. Inspect request types without recording payloads. The scan sends a descriptor to the same-origin recognition endpoint, not a camera image. The normal caregiver photo upload is a separate operation.
6. Delete the saved face, refresh and confirm it is no longer available for matching. Re-enroll with permission and test replacement of the photo, removal of the photo or a name change. Each must clear that enrollment. Test **Delete all saved faces** while retaining directory photos and memories.
7. Record browser and OS, lighting conditions, unusable captures, false matches and missed matches without identifying volunteers. Stop rollout if observed errors could mislead users. A smoke test does not establish population accuracy. The feature has no liveness check and cannot establish identity for authentication.

## 5. Verify alarms and backup delivery

On the host as root in `/opt/memory/current` inspect the timers. The installer already executes one probe and one backup. A scheduled backup also runs maintenance. Review the maintenance SQL and retention policy before any extra execution.

```bash
systemctl list-timers --all memory-monitor.timer memory-backup.timer
systemctl is-active memory-monitor.timer memory-backup.timer
timedatectl
bash aws/operations.sh monitor
journalctl -u memory-monitor.service -u memory-backup.service -n 30 --no-pager
```

Expect an active five-minute monitor and a backup at 02:10 host time. Initial direct executions may have no timer journal entries yet. Check the first scheduled executions as a follow-up.

On the workstation with operator permissions, inspect the exact stack resources.

```bash
resource_id() {
  aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id "$1" \
    --query StackResourceDetail.PhysicalResourceId --output text
}
TOPIC=$(resource_id Notifications)
aws sns list-subscriptions-by-topic --topic-arn "$TOPIC" --query 'Subscriptions[].[Protocol,SubscriptionArn]'
aws cloudwatch describe-alarms --alarm-names "$(resource_id Availability)" "$(resource_id BackupAlarm)" \
  --query 'MetricAlarms[].[AlarmName,MetricName,StateValue,ActionsEnabled]'
aws s3api get-bucket-versioning --bucket "$BUCKET"
aws s3api get-public-access-block --bucket "$BUCKET"
aws s3api list-objects-v2 --bucket "$BUCKET" --prefix backups/ \
  --query 'sort_by(Contents,&LastModified)[-1].[Key,LastModified,Size]'
```

- [ ] Confirm the SNS endpoint is subscribed, both alarms have actions enabled, and CloudWatch → Metrics → MemoryAssist → Stack shows `Healthy=1` and `BackupSuccess=1` for this stack. Check the five-minute minimum and daily maximum windows. Investigate missing, insufficient or breaching data. In staging, conduct an approved notification drill and verify delivery to the on-call recipient. Do not interrupt live services to test alarms.
- [ ] Confirm versioning is Enabled, all public access blocks are true, and a recent nonempty encrypted object exists under `backups/`. A pre-deploy local file alone is insufficient. The host cannot read the remote archives with its application policy.
- [ ] Verify health externally too. A probe from the EC2 host cannot represent every user's network.

## 6. Prove recovery and decide on release

On the **isolated recovery machine**, follow [backup, recovery and rollback](README.md#backup-recovery-and-rollback) using a fresh `restore_` database, authorized S3 read access and the offline key. Rehearse with synthetic data before the first live release. Real backups require a protected recovery environment and authorization to handle personal and biometric data.

- [ ] Confirm expected people and approved memory counts, photo availability, extension and schema. Ensure session, bearer, email and invitation credentials and rate-limit rows were excluded. Never print user data to validate a count.
- [ ] Record the archive timestamp, recovery duration and observed recovery point. Compare with the approved objectives. Reconcile account deletions and withdrawn permissions before serving restored data. Dispose of drill copies under the approved retention policy.
- [ ] Run representative performance tests in staging. Record p95 latency, errors, SMTP throughput, disk growth and camera responsiveness against the team's release criteria. The repository load smoke test only targets localhost.
- [ ] Confirm data handling, retention, biometric consent and accessibility reviews, test cleanup, rollback owner and first scheduled backup follow-up. Do not sign off with unresolved access isolation, backup, TLS, email, or consent failures.

### Troubleshooting and stop conditions

| Symptom | Check and response |
| --- | --- |
| Stack rollback or missing instance | Inspect stack events, IAM provider, AMI parameter, subnet and quotas. Check retained resources before another attempt. |
| SSM offline or bootstrap incomplete | Inspect instance checks, public route, attached role, agent and cloud-init logs. Keep SSH closed. |
| GitHub role or command denied | Check production approval, branch, OIDC audience and subject, repository case, region and latest stack outputs. Review SSM command ID privately. |
| No current symlink after a failed install | Inspect the release directory named for the SHA under /opt/memory and the SSM exit status. Compose may already be running. Avoid a second release until state is known. |
| HTTPS fails or health returns 503 | Verify A/AAAA records, certificate issuance, ports, edge logs, container health, migration exit and database credentials. Never bypass certificate checks. |
| Registration or reset fails | Check SMTP identity, region, TLS, sandbox recipient restrictions, quota, spam filtering and throttling. Redeploy after a secret change. Never log codes. |
| Backup or alarm failure | Check disk space, GPG fingerprint and key expiry, timers, S3 permissions, stack dimension and SNS confirmation. Preserve the last known good archive. |
| Unexpected visibility or incorrect release | Halt onboarding, isolate the affected service using the incident process, preserve redacted evidence and follow the rollback guide. Never delete the database volume as a troubleshooting step. |

### Release record

Copy this into the restricted release ticket. Leave unverified items marked pending.

```text
Environment / AWS region / stack / hostname
UTC start and finish / operator / reviewer
Commit SHA / workflow URL / SSM command ID
Stack and host checks
HTTPS, headers and database checks
Email, reset and session checks
Role isolation, revocation and cleanup
Physical device, recognition and accessibility results
Alarm states / alert recipient confirmed / next scheduled check
Backup timestamp / restore duration / recovery point
Staging performance and capacity evidence
Outstanding risks / mitigation owner / rollback revision
Decision (go, hold or roll back) / approver / follow-up date
```

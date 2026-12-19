# Memory Assist API

Both GET /api/people and GET /api/memories?personId=UUID accept a signed-in session or an administrator-issued bearer token. An explicit Authorization header takes precedence.
The database assigns each token to one assisted user. Missing, expired or invalid
credentials return 401. People outside that account return 404. Health is public.

From memory-assist, configure .env from .env.example and start Docker Compose.
For an existing database, apply the idempotent schema once. Fresh volumes load it automatically.

    docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/schema.sql

As a database administrator, set USER_ID to the intended assisted_users.id.
Issue a 24-hour token and use it locally with Bash.

    TOKEN=$(docker compose exec -T db sh -c 'psql -XAtq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v user_id="$1"' sh "$USER_ID" < database/issue-token.sql)
    curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/people
    unset TOKEN

Keep tokens private and use HTTPS outside localhost. To revoke all tokens for
a user, run the following in psql with the actual UUID.

    DELETE FROM assisted_user_tokens WHERE assisted_user_id = 'USER_UUID';

## Accounts

For an existing volume, reapply the schema above before using the account screens. See the [root guide](../README.md) for local setup.

GET `/api/account` returns `account` and `links`. Signed-out visitors receive a null account and an empty list. Send same-origin JSON to POST `/api/account` with the following fields.

| action | Other fields | Effect |
| --- | --- | --- |
| register | name, email, password, role | Creates an assisted or caregiver account and signs in |
| login | email, password | Starts a 24-hour session |
| logout | None | Revokes this session and clears the cookie |
| invite | None | Caregiver creates a single-use code valid for 15 minutes |
| link | code | Assisted user grants the issuing caregiver read access |
| permission | id, access | Assisted user sets a linked caregiver to edit or read |
| unlink | id | Either party removes a connection using its ID from links |

Use role `assisted` or `caregiver`. Passwords are salted and hashed with scrypt. Session cookies are HTTP-only, SameSite=Lax and Secure in production. Serve production traffic over HTTPS. Bearer tokens cannot manage accounts or connections.

Caregivers pass a linked profile ID as `assistedUserId` to both read APIs. Assisted users can only read their own data. Only approved memories are returned by the people and memories endpoints. Production requires verification. Development can opt in with REQUIRE_EMAIL_VERIFICATION=true.

## Email and account security

Reapply database/schema.sql before upgrading. POST `/api/account` with action `sendCode`, an email and purpose `verify` or `reset`. Verification uses the code field on registration and on first login for previously unverified accounts. Recovery uses action `reset` with email, code and password. Codes expire after 15 minutes, are single-use and are stored as hashes. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM. For local-only testing use a loopback SMTP inbox. Production requires TLS.

Login and registration share a limit of 12 attempts per email per 15 minutes. Email delivery allows four requests per address and code validation allows ten attempts per address in that window. With verification enabled, a 60-request limit also covers these account requests by client. Configure TRUST_PROXY=true only behind a private app listener whose trusted proxy overwrites X-Real-IP. Without a trusted proxy this limit is shared. APP_ORIGIN must match the public browser origin exactly.

Account deletion uses action `deleteAccount` with the current password and requires a signed-in session. Assisted-user deletion cascades to their people, faces and memories. Caregiver deletion removes their links and leaves assisted profiles intact. Logs and backups follow the [operations retention policy](aws/README.md).

## Caregiver dashboard API

Reapply the schema above on existing databases. Existing links keep read access. Only the assisted user can change a link's `can_manage` flag via the account permission action.

GET `/api/manage?assistedUserId=UUID` requires an editing caregiver session and lists people with all memory entries and their review status. POST to the same URL using multipart form data with the header `X-Memory-Assist: manage`. The server checks editing permission again before saving.

| action | Form fields |
| --- | --- |
| savePerson | name, relationship, optional personId to edit, optional photo or removePhoto |
| deletePerson | personId |
| saveMemory | personId, content (up to 2,000 characters), optional memoryId to edit |
| review | personId, memoryId, current content, status (approved or rejected) |
| deleteMemory | personId, memoryId |

New and edited memories start pending. Review requires matching content to avoid approving text that another caregiver changed. The UI filter **Pending review** shows people with pending entries.

Photos accept still JPEG, PNG and WebP files up to 5 MiB and 25 megapixels. Sharp rotates and resizes each image to fit within 768 × 768 pixels and saves a JPEG without source metadata in PostgreSQL. GET `/api/photo?assistedUserId=UUID&personId=UUID` checks read access and disables caching. Include the database in backup and retention plans.

## Face recognition

Reapply the schema for the nullable `vector(128)` descriptor, consent timestamp and model version on each person. Enrollment is off by default. The account holder attests to the subject's permission. This is not independent identity or consent verification.

The npm hooks for dev, build and coverage copy the pinned face-api detector, landmark and descriptor weights and license into the ignored `public/face-models` directory. Run `node scripts/face-models.mjs` first if invoking Next directly. Deploy these public assets along with the app. The browser loads the model bundle on demand, with no external inference service.

GET `/api/recognition` lists enrolled person IDs and whether each model version is current. POST uses same-origin JSON and an assisted-user session. Caregivers and bearer tokens cannot access these operations.

| Action | Behavior |
| --- | --- |
| enroll | Store a descriptor with permission, version, person ID, name, photo URL and SHA-256 photo check. A stale profile returns 409. |
| match | Compare a consented, versioned scan with this account's active descriptors. Return one candidate ID or null. |
| forget | Delete enrollment for the supplied personId. |
| clear | Delete all enrollments for the signed-in user. |

The browser screens for one detected face, minimum detector score 0.8 and a face box at least 72 pixels across both dimensions. Detection confidence measures face presence. Identity comparison uses pgvector Euclidean distance. The nearest match must be within 0.48 and at least 0.08 closer than the runner-up. These are initial heuristics, not calibrated probabilities. The UI asks for confirmation before retrieving the current approved memories for the suggestion.

Use for memory assistance only. There is no liveness check or protection against a photograph being presented to the camera. Before a public rollout, validate accuracy and false matches across representative devices, lighting conditions and users. Review model licensing, consent, biometric retention, database backups and logging. Avoid capturing request bodies or query parameters containing face data in telemetry. Deletion clears active rows, not existing backups.

The browser integration tests run real inference on a bundled face-api demonstration image and a single-person crop using a simulated video stream. Synthetic vectors exercise threshold, ambiguity and access rules. These tests do not measure real-world accuracy.

## Deployment

Follow the [AWS provisioning runbook](aws/PROVISIONING.md) and the [live validation checklist](aws/LIVE-VALIDATION.md) for each release.

## Tests

Use Node.js 22.9 or later. Run `npm ci` in memory-assist, then start the development server on http://127.0.0.1:3000 with a dedicated local PostgreSQL database and the current schema. Run the tests from memory-assist in another terminal. Both processes must use the same database settings. The test runner loads `.env` when present, and exported PG variables take precedence.

```bash
npm test
```

The Node.js tests exercise the live HTTP routes and check database effects. They cover account validation, session isolation, concurrent code redemption, permission changes, per-profile record ownership, memory status and ordering, deletion cascades and photo processing.

Install Chromium once for the Playwright tests, or set `CHROMIUM_PATH` to a compatible local executable.

```bash
npx playwright install chromium
npm run test:browser
npm run test:all
```

After `npm run build`, run `npm run test:release` with OpenSSL available. It starts the production app on 127.0.0.1:31848, a disposable local STARTTLS inbox and a bounded load smoke test. Run `npm run test:load` separately against a running local app on port 3000 or TEST_PORT. Never use production data for these tests.

The browser tests cover desktop sign-in and a mobile workflow using separate caregiver and assisted-user sessions. The combined command runs the API suite first, then the browser suite.

Tests create random accounts and remove their profiles and associated records in teardown, including after assertion failures. Interrupting the process or using different database settings for the app and runner can leave test data behind. Avoid running the suite against shared or production data.

## Application coverage

With the same test database settings and Chromium setup as above, run `npm run coverage` on Linux with Node.js 22.13+ or 24+. The runner starts its own Next.js development server on 127.0.0.1:31847. It restarts the instrumented app on 31848 with verification enabled and a local TLS inbox. OpenSSL is required. Port 3000 is not required for this command.

Istanbul instruments a temporary copy of the TypeScript and TSX files under src. The runner merges counters from the server, isolated route tests and Playwright pages after running both suites. Tests, dependencies, generated code, CSS and database scripts are outside the measurement. Open `coverage/index.html` for source annotations or use `coverage/coverage-summary.json` and `coverage/lcov.info` for tooling. Generated reports are ignored by Git.

The database failure tests run the three read handlers in a separate test process with a rejected query stub. This checks HTTP responses and logging without interrupting PostgreSQL. Playwright intercepts selected requests to verify error messages, recovery after reload and retrying a save without losing the draft.

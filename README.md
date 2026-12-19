# Memory Assist AI

Memory Assist AI aims to help people with memory difficulties recognize familiar faces and recall shared experiences. Assisted users can sign in, view familiar people and approved memories, and share read access with caregivers.

The app uses Next.js 16, React 19, TypeScript, and PostgreSQL 16 with pgvector. Caregivers with editing permission can manage people, upload photos and review memories. Assisted users can optionally enroll familiar faces and confirm a suggested match before viewing approved memories.

## Run locally

You'll need Node.js with npm, Docker Compose, and Bash for the examples below. Start in the repository root.

```bash
cd memory-assist
cp -n .env.example .env
npm ci
```

Review the database settings in `.env` and choose a local password before starting PostgreSQL. The default host port is `5433`.

```bash
docker compose up -d db
npm run dev
```

On first startup, PostgreSQL loads the [schema](memory-assist/database/schema.sql) and [demo data](memory-assist/database/seed.sql) into a new volume. If your volume predates email verification and audit logging, follow the [existing database instructions](memory-assist/README.md#memory-assist-api) to apply the schema.

Open [the app](http://localhost:3000) or check [database health](http://localhost:3000/api/health). A successful health check returns `{"status":"healthy","database":"connected"}`.

## Connect a caregiver

1. Open the homepage and choose **Create an account**. Register as an assisted user with a name, email and password of 12–256 characters.
2. In a separate browser profile, register as a caregiver. Choose **Create connection code** and privately share the code with the assisted user.
3. The assisted user enters the code and chooses **Grant access**. Each code works once and expires in 15 minutes. Issuing another code replaces it.
4. Refresh the caregiver page and select **View people**. Either account can choose **Remove** to revoke future access.

## Add people and share memories

1. Under **My caregivers**, the assisted user selects **Allow editing** for a trusted caregiver. New and existing connections default to view only.
2. The caregiver selects **Refresh connections → Manage people → Add person**. Enter a name, relationship and optional photo. Save the person.
3. Write a memory and choose **Add for review**. Review the text and choose **Approve** or **Reject**. The same caregiver can create and approve a memory. Editing the text returns it to pending.
4. The assisted user selects **Refresh people**, searches by name or relationship, and opens a portrait to read approved memories.

Editing permission lets a caregiver see drafts and rejected entries, edit or delete records and approve memories. **Stop editing access** restores view-only access. **Remove** ends the connection. Deleting a person permanently removes their photo and memories.

Each new assisted account starts with an empty profile. Registration never claims existing demo data. To try populated results, use the demo token below. See the [account API and integration tests](memory-assist/README.md#accounts).

## Recognize someone with the camera

This experimental feature is optional. Manual photo selection remains available. Use a recent browser on HTTPS or localhost. For an existing installation, run `npm ci`, reapply [the schema](memory-assist/README.md#memory-assist-api) and restart with `npm run dev`.

1. Ask the person for permission to use their photo for recognition. Use a well-lit, front-facing photo of just that person.
2. As the assisted user, open their portrait. Confirm permission and select **Enroll face**. The browser loads the models from the app on first use.
3. Return to **All people**. Ask permission before checking a face. Confirm it, select **Start camera**, and allow camera access. Frame one face and select **Check face**. The camera stops after capture.
4. Check the proposed name and portrait. Choose **Yes, show memories** to load approved memories. If unsure, choose **No, choose manually**. The app can miss people or suggest the wrong person.

Choose **Delete saved face** on a profile or **Delete all saved faces** in the directory to withdraw enrollment. This keeps ordinary photos and memories. Changing a name or replacing or removing a photo also clears its enrollment.

Camera frames stay in the browser. A numeric face descriptor is sent to the app for comparison. The app stores enrolled descriptors in PostgreSQL and does not persist scan descriptors. Only assisted-user sessions can enroll or search their own directory. See [recognition details and limitations](memory-assist/README.md#face-recognition).

## Try the API

| GET endpoint | Access | Response |
| --- | --- | --- |
| `/api/health` | Public | Database connectivity status |
| `/api/people` | Session or bearer token | The user's people, sorted by name, with approved memories |
| `/api/memories?personId=<uuid>` | Session or bearer token | One person's profile and approved memories, oldest first |

In a second terminal, run these commands from the repository root. The first command after setting `USER_ID` issues a token for Alex Demo. The requests list Alex's contacts and retrieve memories about Sam Demo.

```bash
cd memory-assist
USER_ID=00000000-0000-4000-8000-000000000201
TOKEN=$(docker compose exec -T db sh -c \
  'psql -XAtq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v user_id="$1"' \
  sh "$USER_ID" < database/issue-token.sql)

curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/people
curl -H "Authorization: Bearer $TOKEN" \
  'http://localhost:3000/api/memories?personId=00000000-0000-4000-8000-000000000202'
unset TOKEN
```

Caregiver sessions must supply `assistedUserId` from their connections on both data endpoints. Missing selections return `400` and unauthorized selections return `403`.

Administrators issue tokens for individual assisted users. Tokens expire after 24 hours, and PostgreSQL stores only their SHA-256 hashes. Keep tokens private and use HTTPS outside localhost. Clearing the shell variable leaves the token valid until it expires or an administrator [revokes it](memory-assist/README.md#memory-assist-api).

Missing, invalid, or expired credentials return `401`. For authenticated requests, the memories endpoint returns `400` when `personId` is missing and `404` when the person is unknown or belongs to another user. The health endpoint returns `503` if the database is unavailable.

## Accessibility and account controls

Use **Reading options** for larger text or high contrast. These preferences persist on the device when browser storage is available. Assisted users can select **Read memories aloud** on a profile with approved memories. Speech uses an installed English voice marked local by the browser. Stop playback at any time.

Production requires email verification at registration and on the first sign-in of older accounts. Choose **Send verification code** and enter the emailed code. **Forgot password?** starts recovery. A successful reset revokes active sessions and API credentials. Use **Delete my account** to remove the account and its associated active data.

## Production

Follow the [AWS provisioning runbook](memory-assist/aws/PROVISIONING.md) and the [live validation checklist](memory-assist/aws/LIVE-VALIDATION.md) for each release.

See the [AWS deployment and operations guide](memory-assist/aws/README.md) for CloudFormation, Secrets Manager, private PostgreSQL, HTTPS, deployment controls, monitoring, encrypted backups and recovery. The single-host configuration needs AWS and DNS setup. The repository does not publish releases on push.

## Tests

With the local app running on port 3000 and a dedicated test database configured, run `npm test` from memory-assist for API and PostgreSQL checks. Run `npm run test:all` to include desktop and mobile browser workflows. See the [test setup](memory-assist/README.md#tests) for Chromium installation and database configuration.

## Development

Run commands from [memory-assist/](memory-assist/). The [API handlers](memory-assist/src/app/api/) use a shared [authentication helper](memory-assist/src/lib/auth.ts) and [PostgreSQL pool](memory-assist/src/lib/db.ts).

```bash
npm run lint
npx next typegen && npx tsc --noEmit
```

To stop the development server, press Ctrl+C. Run `docker compose down` to stop PostgreSQL and retain the data volume.

## License

[GNU General Public License v3.0](LICENSE)

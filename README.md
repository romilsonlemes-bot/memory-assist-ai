# Memory Assist AI

Memory Assist AI aims to help people with memory difficulties recognize familiar faces and recall shared experiences. The current prototype provides a **read-only API** that lists people known to an assisted user and retrieves approved memories about each person.

The app uses Next.js 16, React 19, TypeScript, and PostgreSQL 16 with pgvector. The homepage still shows the Next.js starter page. Facial recognition, a caregiver approval interface, and interactive sign-in are planned features.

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

On first startup, PostgreSQL loads the [schema](memory-assist/database/schema.sql) and [demo data](memory-assist/database/seed.sql) into a new volume. If your volume predates token authentication, follow the [existing database instructions](memory-assist/README.md#memory-assist-api) to apply the schema.

Open [the app](http://localhost:3000) or check [database health](http://localhost:3000/api/health). A successful health check returns `{"status":"healthy","database":"connected"}`.

## Try the API

| GET endpoint | Access | Response |
| --- | --- | --- |
| `/api/health` | Public | Database connectivity status |
| `/api/people` | Bearer token | The user's people, sorted by name, with approved memories |
| `/api/memories?personId=<uuid>` | Bearer token | One person's profile and approved memories, oldest first |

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

Administrators issue tokens for individual assisted users. Tokens expire after 24 hours, and PostgreSQL stores only their SHA-256 hashes. Keep tokens private and use HTTPS outside localhost. Clearing the shell variable leaves the token valid until it expires or an administrator [revokes it](memory-assist/README.md#memory-assist-api).

Missing, invalid, or expired credentials return `401`. For authenticated requests, the memories endpoint returns `400` when `personId` is missing and `404` when the person is unknown or belongs to another user. The health endpoint returns `503` if the database is unavailable.

## Development

Run commands from [memory-assist/](memory-assist/). The [API handlers](memory-assist/src/app/api/) use a shared [authentication helper](memory-assist/src/lib/auth.ts) and [PostgreSQL pool](memory-assist/src/lib/db.ts).

```bash
npm run lint
npx next typegen && npx tsc --noEmit
```

To stop the development server, press Ctrl+C. Run `docker compose down` to stop PostgreSQL and retain the data volume.

## License

[GNU General Public License v3.0](LICENSE)

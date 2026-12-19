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

Caregivers pass a linked profile ID as `assistedUserId` to both read APIs. Assisted users can only read their own data. Only approved memories are returned by the people and memories endpoints. Registration does not verify email ownership. Add email verification, password recovery and request throttling before public deployment.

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

## Integration tests

Run the app on port 3000 with a local test database. From memory-assist, use the same PostgreSQL settings as the app.

```bash
node --env-file=.env --test tests/accounts.test.mjs
```

The suite creates temporary accounts and data, tests permissions over HTTP and removes the test records. Use Node.js 22 or later for this command.

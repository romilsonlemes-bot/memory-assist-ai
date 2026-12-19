# Memory Assist API

Both GET /api/people and GET /api/memories?personId=UUID require a bearer token.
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

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

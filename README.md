# Dangote Mentorship Portal

An intelligent, bilingual (EN/FR) mentorship operating system for Dangote Group.
See [CLAUDE.md](./CLAUDE.md) for the full product specification and milestone plan.

## Status

**M0–M2 + Experience-Layer Tier 1** complete (pilot-ready MVP). See
[CHANGELOG.md](./CHANGELOG.md). Production-readiness remediation is tracked in
[docs/production-readiness-fixes.md](./docs/production-readiness-fixes.md).

## Stack

Next.js (App Router) · TypeScript (strict) · Tailwind + shadcn-style UI · Prisma + PostgreSQL ·
Auth.js (Microsoft Entra ID SSO + email/password) · next-intl (EN/FR).

## Getting started

```bash
# 1. Install
npm install

# 2. Configure environment
cp .env.example .env   # then fill in DATABASE_URL, AUTH_SECRET, SEED_* (below), Entra ID, …

# 3. Database
npx prisma migrate dev --name init   # create schema (requires a running Postgres)
npm run db:seed                       # seed the bilingual demo cohort

# 4. Run
npm run dev
```

### Seed credentials

Set both of these in `.env` before seeding. They are **required and have no default**; the seed stops
if either is missing.

| Variable                 | What it sets                           |
| ------------------------ | -------------------------------------- |
| `SEED_SUPER_ADMIN_EMAIL` | Email address of the seeded Super Admin |
| `SEED_DEFAULT_PASSWORD`  | Password shared by every seeded account |

Use a long random value and never commit it. Besides the Super Admin, the seed creates mentors
(`mentor.*@dangote.com`) and mentees (`mentee.*@dangote.com`). The end-to-end tests read the same two
variables, so export them before running `npm run test:e2e`.

Never seed a shared or live database. To create or reset a real administrator, use
`npm run admin:create` (see `scripts/create-admin.ts`).

## Scripts

| Script                | Purpose                          |
| --------------------- | -------------------------------- |
| `npm run dev`         | Start the dev server             |
| `npm run typecheck`   | `tsc --noEmit`                   |
| `npm run lint`        | ESLint                           |
| `npm test`            | Vitest unit/smoke tests          |
| `npm run db:seed`     | Seed the demo cohort             |
| `npm run prisma:migrate` | Create/apply a dev migration  |

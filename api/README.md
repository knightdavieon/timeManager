# timeManager API

Node + TypeScript + Express + Prisma (SQLite). See `../API_CONTRACT.md` for endpoints.

## Setup
```bash
cd api
npm install
npx prisma generate          # npm may block install scripts, so run this yourself
cp .env.example .env         # then set JWT_SECRET (openssl rand -hex 32) and the SEED_OWNER_* values
npm run db:deploy            # create dev.db from the migrations
npm run seed                 # create the first owner account (skips if it exists)
```

## Run
```bash
npm run dev                  # http://localhost:3000/api/health, reloads on change
npm run build && npm start   # compiled build
```

## Test
```bash
npm test                     # rebuilds prisma/test.db from the migrations, then runs vitest
npm run typecheck
```

## Schema changes
Edit `prisma/schema.prisma`, then `npm run db:migrate -- --name <change>` and commit the new migration.

## Notes
- Times are stored in UTC and returned as ISO 8601 strings.
- Auth is a JWT in `Authorization: Bearer <token>`. Every request reloads the user,
  so deactivated accounts get `ACCOUNT_DISABLED` (401) right away.
- Error codes used so far that the contract does not list: `UNAUTHORIZED` (401),
  `INVALID_CREDENTIALS` (401), `FORBIDDEN` (403), `VALIDATION_ERROR` (400),
  `INVALID_JSON` (400), `EMAIL_TAKEN` (409), `NOT_FOUND` (404), `INTERNAL` (500),
  `INVALID_PAIRING_CODE` (400: unknown, used or expired code),
  `INVALID_CURRENT_PASSWORD` (400: wrong current password on `PUT /me/password`),
  `CANNOT_DEACTIVATE_SELF` (400).
- Outside tests (`NODE_ENV=test`), the server and the seed script refuse to start if
  `JWT_SECRET` is missing, under 32 characters, or still the example placeholder.
- Device tokens and pairing codes are stored only as SHA-256 hashes, PINs as bcrypt hashes.
- PIN lockout: 5 failures on a device in a sliding 5 minutes give `TOO_MANY_ATTEMPTS`, even
  for a correct PIN. A successful punch does not reset the count.
- Punches are handled one at a time inside the process, so run a single API instance.

## Date ranges and totals
- `from` and `to` are optional ISO 8601 date-times with `Z` or an offset. A plain date is
  rejected, because it does not say which time zone's midnight is meant.
- `from` is inclusive and `to` is exclusive. A shift belongs to the range its `start` is in, and a
  time entry to the range its `clockIn` is in. Entries are never split, so back-to-back ranges
  count each one exactly once.
- `totalMinutes` adds up completed entries, then rounds down to a whole minute. Open entries
  (`clockOut: null`) are listed but add 0 until the person clocks out.
- The timesheet lists every active staff member, even with no entries. Deactivated staff appear
  when they have entries in the range, or when asked for by `staffId`.

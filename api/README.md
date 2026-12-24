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

After pulling changes that add a migration (such as the logo or the offline kiosk), run
`npx prisma generate` and `npm run db:deploy` again.

### Updating to the offline kiosk release
1. Stop the API and copy the database file (`prisma/dev.db`, or the file in your `DATABASE_URL`)
   somewhere safe.
2. Get the new code, then in `api/`: `npm ci`, `npx prisma generate`, `npm run db:deploy`,
   `npm run build`.
3. Start the API. The first start creates the key pair for offline PINs. There is nothing to set
   in `.env`, and paired tablets stay paired.

### Rolling it back to v0.9.0
The migration only adds tables and columns, so v0.9.0 runs on the new database. **Keep the
database as it is**; nothing in it has to be undone.
1. Stop the API and copy the database file.
2. `git checkout v0.9.0`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Do not run `prisma migrate dev` or `migrate reset`: they can erase the database.

While on v0.9.0:
- Open punch issues are kept but not shown, and do not count in hours. Decide them first if you can.
- Tablets cannot sync, so saved punches stay on them until you update again.
- Punch ids are ignored, so a retried online punch can count twice.

Restore the copy from before the update only if the database itself is damaged. That loses
everything recorded since, including punches the tablets have already deleted. It also loses the key
pair: after updating again a new one is made, and punches still saved with the old key are held as
`UNKNOWN_KEY` for the owner to decide.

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
  `INVALID_JSON` (400), `EMAIL_TAKEN` (409), `NOT_FOUND` (404), `INTERNAL` (500).
- Outside tests (`NODE_ENV=test`), the server and the seed script refuse to start if
  `JWT_SECRET` is missing, under 32 characters, or still the example placeholder.
- Device tokens and pairing codes are stored only as SHA-256 hashes, PINs as bcrypt hashes.
- PIN lockout: 5 failures on a device in a sliding 5 minutes give `TOO_MANY_ATTEMPTS`, even
  for a correct PIN. A successful punch does not reset the count.
- An owner password reset invalidates every token that staff member already had (they get
  `UNAUTHORIZED`). Changing your own password keeps your existing sessions.
- Punches, sync, approvals, automatic closing and deactivation are handled one at a time inside the process, so
  run a single API instance.

## Bulk shifts
- A preview runs the same planning code as a save and only leaves out the write. A save is one
  transaction, so it applies completely or not at all.
- `bulk` needs an active staff member. `bulk-update` and `bulk-delete` also work for deactivated
  staff, like the single-shift routes. `copy-week` lists their shifts as `STAFF_INACTIVE`.
- `bulk-update` keeps each shift's start date and note. Shifts already at the new times are not
  listed. Skipped ones are listed with the new times they would have had.

## Logo
- Stored in the `logos` table, so a database backup includes it. The limit is 1 MB (1,048,576 bytes)
  after decoding. `data` is plain base64, without a `data:` prefix.
- The contents are checked by the format's opening bytes and end marker; the image is not fully decoded.
- `PUT /settings/logo` accepts bodies up to 1500kb; every other route keeps the 100kb limit.

## Automatic closing of open entries
- An open entry is closed at the first Manila midnight after its clock-in, unless it belongs to an
  overnight shift. Then it may stay open until 60 minutes after the scheduled end, and is closed
  *at* the scheduled end. Either way it gets `autoClosed: true`.
- An overnight shift is one that crosses a Manila midnight; ending exactly at midnight is not
  crossing. It applies to an entry if it had not ended at clock-in and starts before the entry's
  first midnight. If several apply, the one that starts first is used.
- The check runs at startup before the server accepts requests, then every minute, and for the
  person concerned right before a punch or deactivation. So an entry can show as open for up to
  a minute after it is due, but a punch never closes an entry that was already due.
- It depends only on stored entries and shifts, so rerunning it changes nothing and it catches up
  after downtime. It uses the shift as it is when the entry is closed: later shift edits do not
  change closed entries.
- Limit: run one API instance. A second one would not overwrite a clock-out with an automatic one,
  but punches and deactivations on different instances would no longer be kept in order.

## Offline punches
- The RSA key pair (2048 bits) is made once and kept in `pin_keys`. Database copies contain the
  private key, so keep them private. The PIN is encrypted as plain UTF-8 digits.
- Every punch with an id is recorded in `kiosk_punches`, in the same transaction as its time entry,
  so an id counts once whether it comes online, by sync, or both. PINs are never stored there.
- A repeated online punch returns the first result without checking the PIN again. If that id came
  by sync and is held or rejected, it gets `VALIDATION_ERROR` instead.
- A punch that is malformed, could not be saved, or reuses an id for another person is left out of
  `received` and added to the device's `pendingCount`.
- If several reasons apply, the first of `UNKNOWN_KEY`, `WRONG_PIN`, `STAFF_INACTIVE`,
  `FUTURE_TIME`, `UNMATCHED` is given. Unknown staff and staff without a PIN are `WRONG_PIN`.
- `FUTURE_TIME` allows 5 minutes, the same as `CLOCK_WRONG`, because tablet clocks run slightly off.
- A punch is matched to the entries as they were at its `punchedAt`. One that falls inside, or would
  overlap, finished work is held as `UNMATCHED`.
- A clock-in whose automatic closing time has already passed is saved as closed (`autoClosed`), and
  its real clock-out replaces that. So approve a held clock-in before its clock-out. Until then its
  automatic end can overlap a later entry of that day and count those minutes twice.
- `lateMinutes` is worked out on every read from the current shifts, in whole minutes rounded down.
  Editing a past shift changes it, and entries from before this release get it too.

## Date ranges and totals
- `from` and `to` are optional ISO 8601 date-times with `Z` or an offset. A plain date is
  rejected, because it does not say which time zone's midnight is meant.
- `from` is inclusive and `to` is exclusive. For a Manila calendar day, send its midnights as UTC:
  December 1 is `from=2026-11-30T16:00:00Z&to=2026-12-01T16:00:00Z`.
- A shift belongs to the range its `start` is in. A time entry is listed in every range it overlaps
  (timesheet and `/me/entries`), always whole, with its real clock-in and clock-out.
- `totalMinutes` counts only the part of each completed entry inside the range, so overnight work is
  split between its Manila days. The sum is rounded down once to a whole minute, so separate day
  totals can add up to slightly less than the total for the whole period.
- Open entries (`clockOut: null`) are listed but add 0 until they are closed.
- The timesheet lists every active staff member, even with no entries. Deactivated staff appear
  when they have entries in the range, or when asked for by `staffId`.

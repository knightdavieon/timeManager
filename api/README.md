# timeManager API

Node + TypeScript + Express + Prisma (SQLite). See `../API_CONTRACT.md` for endpoints.

## Setup
```bash
cd api
npm install
npx prisma generate          # npm may block install scripts, so run this yourself
cp .env.example .env         # then set JWT_SECRET (openssl rand -hex 32) and the SEED_OWNER_* values
npm run db:deploy            # create dev.db from the migrations
npm run seed                 # create the first owner, who is the main owner (does nothing once any owner exists)
```

After pulling changes that add a migration (such as the logo or the offline kiosk), run
`npx prisma generate` and `npm run db:deploy` again.

### Updating to the offline kiosk release
1. Stop the API and copy the database file (`prisma/dev.db`, or the file in your `DATABASE_URL`)
   somewhere safe.
2. Get the new code, then in `api/`: `npm ci`, `npx prisma generate`, `npm run db:deploy`,
   `npm run build`.
3. Start the API. The first start creates the key pair for offline PINs. There is nothing you have
   to set in `.env` (clock-out alerts are optional, see below), and paired tablets stay paired.

### Rolling it back to v0.9.0
The migrations only add tables and columns, so v0.9.0 runs on the new database. **Keep the
database as it is**; nothing in it has to be undone.
1. Stop the API and copy the database file.
2. `git checkout v0.9.0`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Do not run `prisma migrate dev` or `migrate reset`: they can erase the database.

While on v0.9.0:
- Open punch issues are kept but not shown, and do not count in hours. Decide them first if you can.
- Tablets cannot sync, so saved punches stay on them until you update again.
- Punch ids are ignored, so a retried online punch can count twice.
- No clock-out alerts are sent. You can leave the `TELEGRAM_*` lines in `.env`. After updating
  again, alerts that were already sent are not repeated.

Going back only to a build from before unanswered punches and clock-out alerts (batch 7) works the
same way, with that commit instead of the tag. That build does show punch issues, but do not approve
any whose action is `unknown` (it would treat them as clock-outs) or whose reason is `OVERLAP` (it
does not prevent overlaps). Decide them before going back, or leave them until you update again.
Unanswered punches still on a tablet stay there until then.

Restore the copy from before the update only if the database itself is damaged. That loses
everything recorded since, including punches the tablets have already deleted. It also loses the key
pair: after updating again a new one is made, and punches still saved with the old key are held as
`UNKNOWN_KEY` for the owner to decide.

### Rolling back corrections and leave
The migration `20261227000000_corrections_and_leave` only adds the tables `correction_requests` and
`leave_requests`, so the build before it (and v0.9.0) runs on the new database. **Keep the database
as it is**; do not drop the tables or undo the migration.
1. Decide the open requests first if you can.
2. Stop the API and copy the database file.
3. `git checkout` the earlier commit or tag, then in `api/`: `npm ci`, `npx prisma generate`,
   `npm run build`. Start it. Do not run `prisma migrate dev` or `migrate reset`.

While on the earlier build, requests are kept but cannot be filed, seen or decided. Corrections that
were already approved stay in the time entries. Updating again (with `npm run db:deploy`) brings all
requests back.

### Rolling back the choice of replaced records
The migration `20261228000000_replaced_entries` only adds the table `replaced_entries`, so the build
before it (and v0.9.0) runs on the new database. **Keep the database as it is**; do not drop the
table, as it holds the only full copy of replaced records.
1. Stop the API and copy the database file.
2. `git checkout` the earlier commit or tag, then in `api/`: `npm ci`, `npx prisma generate`,
   `npm run build`. Start it. Do not run `prisma migrate dev` or `migrate reset`.
3. Roll `web/` back with it: approving is different in the two builds.

While on the earlier build, hours stay correct, because replaced records are no longer among the time
entries. It again picks the record to change by itself, so leave requests with stray records open. It
shows only the earliest replaced record of a request. After updating again (with `npm run db:deploy`)
everything replaced is shown, including by requests approved in the meantime.

### Rolling back payroll
The migration `20261229000000_payroll` only adds the tables `pay_settings`, `holidays`, `daily_rates`
and `short_decisions`, so the build before it (and v0.9.0) runs on the new database. **Keep the
database as it is**; do not drop the tables or undo the migration.
1. Export the CSV of any cutoff you still need.
2. Stop the API and copy the database file.
3. `git checkout` the earlier commit or tag, then in `api/`: `npm ci`, `npx prisma generate`,
   `npm run build`. Start it. Do not run `prisma migrate dev` or `migrate reset`.
4. Roll `web/` back with it if it already has the payroll screens.

While on the earlier build there is no report, and corrections use a cutoff day of 15 whatever was
set. Hours are not affected. After updating again (with `npm run db:deploy`) all settings, holidays,
rates and decisions are back.

### Rolling back rest day pay
The migration `20261230000000_rest_day_pay` only adds the table `rest_day_decisions`, so the build
before it (and v0.9.0) runs on the new database. **Keep the database as it is**; do not drop the
table or undo the migration.
1. Note the pay of any cutoff you still need, because the earlier build works it out differently.
2. Stop the API and copy the database file.
3. `git checkout` the earlier commit or tag, then in `api/`: `npm ci`, `npx prisma generate`,
   `npm run build`. Start it. Do not run `prisma migrate dev` or `migrate reset`.
4. Roll `web/` back with it if it already has the rest day decisions.

While on the earlier build, any work on a rest day pays the full daily rate, also in past cutoffs, and
decisions on rest days are kept but not used. Hours are not affected. After updating again (with
`npm run db:deploy`) the decisions count again.

### Rolling back login limits (v1.0.1)
There is no migration, so v1.0.0 runs on the same database and nothing in it has to be undone.
1. Stop the API and copy the database file.
2. `git checkout v1.0.0`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Do not run `prisma migrate dev` or `migrate reset`.

While on v1.0.0, wrong logins are not limited, `HOST` is ignored and the API listens on every address
of the machine, so make sure the firewall blocks its port. A password that was reset stays reset.

### Rolling back documents and signing (v1.3)
The migration `20261231000000_documents` only adds the tables `document_versions`,
`document_signatures` and `employment_details`, so v1.2.1 runs on the new database. **Keep the
database as it is**; do not drop the tables, as they hold the only copy of what was signed.
1. Decide the open punch issues first if you can.
2. Stop the API and copy the database file.
3. `git checkout v1.2.1`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Do not run `prisma migrate dev` or `migrate reset`.
4. Roll `web/` back with it.

While on v1.2.1, nobody has to sign and nobody is stopped from clocking in. Signed documents are kept
but cannot be seen. Punches held as `NOT_SIGNED` stay on Punch issues and can be approved or rejected
there. After updating again (with `npm run db:deploy`) everything is back and the rule applies again.
Saved punches are judged by what was published and signed at their own time, so a clock-in by someone
unsigned that a tablet made during the rollback and sends after it is held.

### Rolling back the punch after an unanswered one (v1.4)
No database change, so v1.3.1 runs on the same database. Keep it as it is.
1. Stop the API and copy the database file.
2. `git checkout v1.3.1`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Do not run `prisma migrate dev` or `migrate reset`.
3. Roll `web/` back with it.

Punches held by the new rule are ordinary `NOT_SIGNED` ones: they stay on Punch issues and can be
approved or rejected there. While on v1.3.1, the punch after an unanswered one that follows a held
clock-in can clock the person in by mistake again.

### Updating to owners, links and personal details (v1.5)
The migration `20270102000000_owners_and_hiring` only adds tables. Accounts, passwords, PINs and every
other record stay as they are. The owner account made first becomes the main owner.
1. Stop the API and copy the database file.
2. Get the new code, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`.
3. `npm run show-main-owner` shows who will be the main owner. It only reads. Go on if that is right;
   if not, go on as well and do step 5.
4. `npm run db:deploy`.
5. Only if it must be someone else, or that account is switched off: `npm run set-main-owner`.
6. Start the API. Tablets stay paired, and punches saved on v1.4.0 can still be sent.

### Rolling back owners, links and personal details (v1.5)
v1.4.0 runs on the new database. **Keep the database as it is**; do not drop the new tables.
1. Decide waiting applications first if you can. Stop the API and copy the database file.
2. `git checkout v1.4.0`, then in `api/`: `npm ci`, `npx prisma generate`, `npm run build`. Start it.
   Skip `npm run db:deploy`, and do not run `prisma migrate dev` or `migrate reset`.
3. Roll `web/` back with it.

While on v1.4.0:
- Invited people and applicants have no account, so they cannot log in and are not in the staff list.
  Invitations, employee links and applications do not work until you update again. Their 72 hours go on.
- Removed co-owners still have no access, but **any owner can switch any owner on or off**, also the
  main owner. Do not run the seed: it would add an owner.
- Approved employees are ordinary staff and keep working. Personal details are kept but not shown.
- The punch after a held clock-in can clock someone in by mistake again after an approved correction.

After updating again (with `npm run db:deploy`) everything is back. Check `npm run show-main-owner`.

## Run
```bash
npm run dev                  # http://localhost:3000/api/health, reloads on change
npm run build && npm start   # compiled build
```

### Listening address
The API listens on `HOST` and `PORT` from `.env`. Without `HOST` that is `127.0.0.1`: only this
machine can connect, so visitors come in through Caddy (`reverse_proxy localhost:3000`) or the
Vite dev server. `HOST="0.0.0.0"` opens it to the network, without HTTPS. Restart after a change.

### Reset a forgotten owner password
On the server, in `api/`, as the user that runs the API and after `npm run build`:
```bash
npm run reset-owner-password
```
It asks for the owner's email and twice for the new password (at least 8 characters), which is not
shown while typing. It works only for owner accounts and only in a terminal, and takes no arguments.
The owner is signed out everywhere. If the login is locked after too many wrong passwords, restart the
API: that lifts the lock. Staff passwords are reset by an owner in the app.

### Main owner
Run these like the command above. Whoever can use the server can use them.
```bash
npm run show-main-owner      # who is the main owner, or will be after the v1.5 update; only reads
npm run set-main-owner       # names another owner as main owner
```
`set-main-owner` asks for the email of an active owner account and then for a `yes`. It works at once,
without a restart. The previous main owner becomes a co-owner, whom the new one can remove. It is not
in the owner history of the app.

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
- Outside tests (`NODE_ENV=test`), the server and the seed script refuse to start if
  `JWT_SECRET` is missing, under 32 characters, or still the example placeholder.
- Device tokens and pairing codes are stored only as SHA-256 hashes, PINs as bcrypt hashes.
- PIN lockout: 5 failures on a device in a sliding 5 minutes give `TOO_MANY_ATTEMPTS`, even
  for a correct PIN. A successful punch does not reset the count.
- An owner password reset invalidates every token that staff member already had (they get
  `UNAUTHORIZED`). Changing your own password keeps your existing sessions.
- Login limits: 5 wrong passwords in 15 minutes for one email from one address, or 20 in an hour for
  one email from anywhere, give `TOO_MANY_ATTEMPTS` (429), also for unknown emails and for the right
  password. Both windows slide. Refused attempts are not counted, and a successful login does not
  reset the count. Logins for one email are handled one at a time, so parallel ones count too.
- The counts are in memory, so a restart clears them. They are dropped after an hour, and at most
  10,000 emails without an account are kept (the oldest go first; real accounts are never pushed out).
- Erased data (`PRAGMA secure_delete`) is overwritten, so a rejected applicant's details are not left in
  unused space of the database file or of new backups. SQLite keeps this setting per connection, so the
  API uses one connection that stays open (`src/db.ts`), whatever `DATABASE_URL` says. Older backups
  are not changed.
- The visitor's address is the one Caddy forwards in `X-Forwarded-For`. That header is only used on
  connections from this machine; for others the address of the connection itself counts.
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
- `PUT /settings/logo` accepts bodies up to 1500kb; signing accepts
  300kb (see below) and every other route keeps the 100kb limit.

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
  `FUTURE_TIME`, `NOT_SIGNED`, then `UNMATCHED` or `OVERLAP`, is given. Unknown staff and staff without a PIN are
  `WRONG_PIN`.
- An unanswered punch (`unknown`) is only ever `WRONG_PIN` or `NO_ACTION`. So `NO_ACTION` can also
  mean that the PIN could not be checked (unknown key), or that the person is inactive. Approving it
  stores the owner's answer as its action, also when the answer is `PUNCH_CONFLICT`. The reason stays
  `NO_ACTION`, which is how the server knows that the answer may still be changed while it is open.
- Only approving the clock-in applies an earlier pair. If the clock-out is answered last, both
  answers are saved, and approving the clock-in again (no action needed) applies them.
- `FUTURE_TIME` allows 5 minutes, the same as `CLOCK_WRONG`, because tablet clocks run slightly off.
- A punch is matched to the entries as they were at its `punchedAt`. `UNMATCHED` means a clock-in
  while clocked in, or a clock-out with nothing to close. `OVERLAP` means it would overlap other work.
- A clock-in whose automatic closing time has already passed is saved as closed (`autoClosed`), and
  its real clock-out replaces that.
- A clock-in earlier than an existing entry is only applied together with its clock-out: the first
  valid one after it in the same request or, when approving, the first held one. That clock-out must
  also come before the entry would have been closed automatically. Both are saved in one transaction.
- An open entry is closed automatically where the person's next entry starts, if that comes first.
  Overlaps saved by earlier builds between entries that are already closed are not changed.
- If a tablet's clock is slightly fast, a synced entry can end just after the server's time. An
  online clock-in right after it starts where that entry ends.
- `lateMinutes` is worked out on every read from the current shifts, in whole minutes rounded down.
  Editing a past shift changes it, and entries from before this release get it too.

## Documents and signing
- Every publish adds a row to `document_versions`, and every signature one to `document_signatures`
  with the filled-in text, name, address and image. No code changes or deletes either.
- Both hold personal data, so keep database copies private. Unexpected errors while signing are
  logged without their details, because a database error can quote the values.
- A title can have neither [brackets] nor fill-ins. A text has at most 20,000 characters. Fill-ins
  must be typed exactly: `{{ name }}` with spaces is refused.
- Fill-ins read like `January 16, 2027` and `1,250.00`.
- `revision` is a hash of the version and the text as filled in for that person, so it changes only
  if something they read changes. `missing` lists only details the text uses.
- For an unpublished document staff get status `unpublished`, version 0 and an empty text.
- `PUT /staff/:id/employment` needs all three fields; null clears one.
- `/me/documents` and `/me/signatures` are for staff; owners get `FORBIDDEN`.
- A signature must be one intact PNG (checksums, image data that unpacks, nothing after the end) of
  at most 204,800 bytes, as plain base64 without a `data:` prefix. The signing route accepts bodies
  up to 300kb.
- `ALREADY_SIGNED` is checked before `VERSION_CHANGED`, so trying again after a lost answer says that
  it worked. `VERSION_CHANGED` comes before `DETAILS_MISSING`.
- A signature counts if its version is at least the last one published with `requireResign`, or any
  version if there is none. In the status list `needs_to_sign` can have a version: an older one.

**Clocking in** (`src/signingRule.ts`)
- What counts is what was published and signed up to the time of the punch. Clocking out, approvals
  and corrections never look at signatures.
- `NOT_SIGNED` comes before `UNMATCHED` and `OVERLAP`. An unanswered punch stays `NO_ACTION`.
- After a clock-in held as `NOT_SIGNED`, the person's next punch is held as well, until the owner
  decides on the clock-in or a forgotten clock-out would be closed. A punch that closes an open
  record is never held, and wrong PINs do not count as the next punch.
- Online that punch is stored as `out`, also without an id from the tablet. A saved punch keeps the
  In or Out that was chosen on the tablet; if it is an In, the punch after it is held too.
- An open `NO_ACTION` punch of someone unsigned at its `punchedAt` counts like a held clock-in, also
  when its PIN could not be checked, as that is not stored. It stops counting once the owner has
  answered "out", even if that approval was a `PUNCH_CONFLICT`.
- An open `NO_ACTION` punch that is the next punch after a held clock-in counts the same way, also
  for someone who had signed by then, and passes it on to an unanswered punch after it (v1.4). The
  time limit stays that of the held clock-in, also if the person was still unsigned. The punch
  before it may have been rejected since, if it was still open at the `punchedAt` of the later one.

- An approved correction neither ends this rule nor shortens its time limit (v1.5). A real punch does,
  also if a correction has replaced its record since.

## Owners
- The main owner is the one row in `main_owner`. If there is none, the oldest owner counts.
- A "removed" co-owner is an owner account that is not active, also if an earlier build did that.
- Any change to another owner under `/staff/:id` is refused by one check in `src/routes/staff.ts`, which
  also covers the `/staff/:id/...` routes in other files.
- The own password check counts in memory, per account, over a sliding 15 minutes. A restart clears
  it, unlocking a login does not, and the right password does not reset it.
- The history is newest first. Actions: `invited`, `cancelled`, `accepted`, `removed`, `restored`. `by` is
  null when the fifth wrong try cancelled an invitation. Names are kept as they were then.
- `GET /owners` lists only invitations that can still be accepted. Expired ones no longer block an email.
- A code that is not 6 digits or an email that is not one is `VALIDATION_ERROR` and not a wrong try.

## Locks
- `lockedUntil` is when the lock ends if nothing else happens. `wrongTries` are those of the last hour.
  With one place locked and another too, the later time is shown.
- Unlocking a login forgets all its wrong passwords. Unlocking something that is gone, switched off or
  revoked is `NOT_FOUND`. `GET /unlocks` is newest first.

## Employee links and personal details
- Only hashes of link tokens are stored. The 6-digit code is stored with bcrypt.
- `/links/check` takes both kinds of link. On the other kind's own route a token is `LINK_INVALID`.
- A link that was used says so, even after it expired.
- The form is refused with `EMAIL_TAKEN` also for an open invitation or another waiting application.
- Waiting forms are only in `employee_applications`. Approving copies the details, password and PIN to the
  new account in one transaction; both decisions then clear them from the application.
- Personal details are in `personal_details`, apart from `users`, so that no other route returns them by
  accident. `PUT /staff/:id/personal` needs all four fields; null clears one.
- Database copies hold all of this, also details erased later. Keep them private.
- Unexpected errors on these routes are logged without the database's message.

## Correction and leave requests
- Both take the PIN in the request, checked by the same code and with the same lockout count as
  punching. A malformed request is refused before the PIN is checked. PINs are not stored or logged.
- The current cutoff is worked out from the server's time in Manila and the `cutoffDay` pay setting.
  It is only checked when a correction is filed, so the owner can still decide it later.
- A correction's `clockIn` must be on its `date` in Manila, and its `clockOut` after that, by at most
  24 hours and not in the future. Overnight work belongs to the date it starts.
- The owner chooses which records an approval replaces, from `dayEntries`. Records due for automatic
  closing are closed first. If the requested times overlap a record that was not chosen, approving
  gives `PUNCH_CONFLICT` and the request stays open. It is all one transaction.
- The new record has a new id, `autoClosed` false, and no received times, flags or device, because
  its times come from the request and not from punches. A late synced clock-out cannot change it.
- History: replaced records move from `time_entries` to `replaced_entries` with all their values and
  their old id, linked to the request. `entryId` on the request is the new record. If that one is
  replaced later, its row in `replaced_entries` has the same id, which links the corrections.
- `originalClockIn` and the like on the request still holds the earliest replaced record. Requests approved by an
  earlier build have only that, and `replacedEntries` is then read from it.
- `dayEntries` shows the records as they are now, also for requests that are already decided.
- Rejected requests replaced nothing, so their original times are null. Earlier builds showed the
  record they were compared with; that is still in the database.
- Leave may be in the past or future and has no maximum length. Approving it changes no shifts or
  time entries.

## Payroll
The rules are in `src/payRules.ts`, which uses no database. The report is worked out on every read, so
later changes to records, shifts, holidays or settings also change past cutoffs. Where the contract
leaves something open, this is what the code does:

**Settings, holidays and rates**
- `PUT /pay-settings` needs every field. Each save is a new row and the last one applies to every
  cutoff, also past ones. `cutoffDay` is 1 to 27, so that February always has two cutoffs.
- One holiday per date. A rate may start in the past. With two rates for one date, the last one saved
  counts. `GET /staff/:id/rates` is ordered so that the one that counts comes last.

**Days**
- `from` and `to` are the first and last date of a cutoff, both included. Every date is listed.
- An entry belongs to the date of the shift it overlaps, otherwise to the date it starts. If it runs
  into the next day's shift it is listed on both, and each minute counts once.
- `workedMinutes` and `nightMinutes` cover the time that counts: from the scheduled start to the
  scheduled end, plus counted overtime. A gap during a shift is not worked and not short time.
- Overtime is time clocked in after the end; time away is left out. Rest days have no overtime.
- `shortMinutes` and `overtimeMinutes` are before offsets. `offsetMinutes` is the part of that day's
  short time that was filled. Short days are filled in date order.
- `pay` is null while pending: a day with a flag, a day that is not over yet, or no daily rate.
  `totals.pay` adds up the known days, and `totals.pending` is true if any day is null.
- Days that need checking have no short time or overtime and take no part in offsets, because an
  automatic clock-out would otherwise settle the pay of other days.
- An unreviewed punch counts for its own date and for any shift it is within 2 hours of.
- The contract has no pay rule for these, so they are flagged `NEEDS_CHECKING` and no amount is
  worked out: two shifts on one date, a shift overlapping the next day's, and work on approved leave.
- `regularHolidayOffPercent` is that share of the daily rate, not added to a full day's pay. It is for
  regular holidays without a shift, work or leave. A missed shift on a holiday stays unpaid.
- `nightPayPerHour` is paid by the minute. Amounts are rounded to the nearest centavo.

**Rest days**
- Less than one whole minute of work counts as none and pays 0.
- On a holiday without a shift both percents are added up: with 30 and 100, a full day pays 230
  percent of the daily rate and half a day 115.
- A decision needs a day that is over, has a daily rate and does not need checking. Its `pay` is without
  night pay, which is added on top, so `pay` in the report can be higher than what was decided.
- A decision is kept with the minutes it was made for. If those change, or the most the day can pay
  drops below it, the day is `REST_DAY_UNDECIDED` again. All decisions are kept and the last one counts.

**Short time decisions**
- A decision is kept with the short time it was made for. If that changes, for example through a
  correction or a new offset, it no longer counts and the day is pending again.
- It can be replaced by a new one, and cannot deduct more than the day pays. All are kept.

**Warning and CSV**
- `unsyncedWarning` is always true while a cutoff is still running and a tablet is paired. A revoked
  tablet counts only for the cutoff it was revoked in and earlier ones, if it still had punches.
- The CSV has hours with two decimals, and no mark for days that are still pending: look at the
  report first. Names that a spreadsheet could run as a formula get an apostrophe in front.

## Clock-out alerts (Telegram)
Two hours after a shift ends, the owner gets a message if the person clocked in for it and has no
real clock-out. Alerts are off until both settings are filled in.

### Setting it up
1. In Telegram, open a chat with **@BotFather** and send `/newbot`. Choose a name and a username
   ending in `bot`. BotFather replies with the token. Treat it like a password.
2. Everyone who should get alerts opens the new bot and presses **Start**; a bot cannot write first.
   For a group, add the bot to it and send `/start@<bot username>` there.
3. Find the chat ids: open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and look for
   `"chat":{"id":...}`. Group ids are negative; keep the minus sign. If the list is empty, send
   the bot another message and reload. The address contains the token, so do not share it, and
   remove it from the browser history.
4. In `.env`, then restart the API:
   ```
   TELEGRAM_BOT_TOKEN="<token>"
   TELEGRAM_CHAT_IDS="123456789,-1001234567890"
   ```
To turn alerts off, empty either one and restart. If the token leaks, send `/revoke` to BotFather
and put the new token in `.env`.

### How it works
- Checked at startup and every minute, for shifts that ended 2 to 24 hours ago, outside the punch
  queue, so a slow Telegram never delays a punch.
- A clock-in counts for a shift if it is before the shift's end and on the Manila day it starts, or
  later. If another shift of that person ended in between, it was for that one. Back-to-back shifts
  share a clock-in, so each can give an alert.
- The message says it may be wrong if a tablet that is not revoked has not synced since the shift
  ended or still has unsynced punches.
- `shift_alerts` has one row per shift and chat, written before sending. Refused sends and failed
  connections are retried every 5 minutes, unless a real clock-out has arrived. If the answer is
  unclear or the API stops while sending, the alert is **not** sent again: it may have arrived, and
  repeating one is ruled out. In that rare case an alert can be lost.
- `Telegram refused an alert` in the log: HTTP 401 or 404 is a wrong token, 400 a wrong chat id, 403
  someone who has not pressed Start or has blocked the bot. The token is never logged.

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

# Changelog

## 1.5.0 (not live yet)
- Owners see locked tablets and logins and can unlock them
- A main owner who alone adds, removes and restores co-owners; co-owners join by invitation
- New employees fill in a form from a one-time link; an owner approves before anything is active
- Phone, address and emergency contact, seen only by owners and the person
- A truer message on the tablet; an approved correction no longer ends the held punch rule early
- Fixes a stall when many shifts are changed while people clock in or out

Update: API and web, with a database update (`npm run db:deploy`). Set `VITE_CAFE_LEGAL_NAME` before
building the web. Follow "Updating to v1.5" in `docs/PRODUCTION_UBUNTU24.md`.

Roll back to v1.4.0: keep the database; the update only adds to it. Follow "Rolling back from v1.5"
in the same guide. v1.4.0 does not protect the main owner, and links do not work there.

## 1.4.0 (live 2026-12-28)
- After a clock-in that is waiting for review, a punch with no In or Out answer also holds the
  person's next punch, so going home is not recorded as a clock-in
- Clearer reason on Punch issues for punches held this way

Update: API and web. No database change. Reload every tablet after the update.

Roll back to v1.3.1 (the tag must exist first): keep the database as it is. Stop the API and copy the
database file. Check out `v1.3.1`, then in `api/` run `npm ci`, `npx prisma generate` and
`npm run build`, and in `web/` run `npm ci` and `npm run build`, then copy `dist/` to the web folder.
Do not run `prisma migrate dev` or `migrate reset`. Start the API and reload every tablet. Held
punches stay on Punch issues; the old going-home mistake can happen again.

## 1.3.1 (tagged; went live as part of 1.4.0)
Tag `v1.3.0` has no signing code. Do not deploy it; use `v1.3.1`.

- Owners publish an Employment Agreement and a Non-Disclosure Agreement; staff read and sign them on
  their own phones
- Once both are published, staff who have not signed cannot clock in; their saved punches are held
  for an owner to review
- Owners set each person's position, start date and employment type, and can view and print signed
  copies

Update: API and web, with the database update (`npm run db:deploy`). Reload every tablet after the
update and **before** publishing the documents.

Roll back to v1.2.1: the database update only adds tables. **Keep the database as it is**; the new
tables hold the only copy of what was signed. Decide open punch issues if you can, stop the API, copy
the database file, check out `v1.2.1`, then in `api/` run `npm ci`, `npx prisma generate` and
`npm run build`, and rebuild `web`. Do not run `prisma migrate dev` or `migrate reset`. While rolled
back, nobody has to sign, and signed documents are kept but cannot be seen.
Run `npm ci` in `web` before building it, start the API again, and reload every tablet.

## 1.2.1 (not released)
- Fixed: wood plank lines ran down the side menu, kiosk header and login card
- More compact screens on computers; dashboard cards pack closely

Roll back to v1.2.0: check out `v1.2.0`, rebuild `web` and copy it to the web folder.

## 1.2.0
- New cafe design on all screens, grouped owner menu
- Owner dashboard
- Print timesheets or save as PDF: full details, or a staff view without money

Roll back to v1.1.0: check out `v1.1.0`, rebuild `web` and copy it to the web folder. No server or
database change.

## 1.1.0
- Wrong password attempts are limited
- The API accepts connections only from its own server (`HOST` setting)
- Owners can change their password; server command resets a forgotten one

Roll back to v1.0.0: check out `v1.0.0`, reinstall and build. No database change. The old version
listens on all interfaces again and has no login limits.

## 1.0.0
Tagged by the owner:
- Offline kiosk: installable, saves punches without internet and sends them later
- Punch issues page for owners; late, sync gap and wrong-clock marks
- Devices page shows last sync and unsynced count
- Unanswered In/Out punches are saved for owner review
- Overlapping hours are not allowed
- Missed clock-out alert by Telegram (off until set up)
- Owner can save In/Out answers on unanswered punches
- Bigger logo, smaller app name, live clock on the kiosk
- Correction and unpaid leave requests from the tablet, approved by owners
- Fixed: kiosk could forget it was offline, or lose a "not sent" message
- Owner picks which records a correction replaces
- Pay settings, holidays and daily rates, set by owners
- Cutoff report with offset, short-time decisions and pay (owners only)
- Hours-only CSV export per person
- Rest day pay: full day from 8 hours, half from 4, owner decides below 4

### Rolling back to v0.9.0
1. Make sure every tablet shows nothing unsynced, and decide open punch issues.
2. Stop the app and copy the database file.
3. `git checkout v0.9.0`, then install, `npx prisma generate`, build and start as usual.
4. Keep the current database. The update only adds tables and columns, so v0.9.0 runs on it.
5. Never clear the tablet's browser data while it has unsynced punches.

A tablet may keep showing the newer kiosk screen from its stored copy. It can still clock in
and out online, but cannot sync saved punches until you update again. Details: `api/README.md`.

## Before 1.0.0 (prototype, merged to main)
- Owner, staff and kiosk screens; login and staff management
- Tablet pairing, PIN clock in and out, who-is-in
- Shifts, bulk scheduling, timesheet
- Automatic closing of forgotten clock-outs
- Cafe logo
- Guide for running on Mac, PC or a VPS

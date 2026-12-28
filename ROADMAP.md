# Roadmap

## Milestone 1 (v1.0): built, waiting for owner testing
Finish the prototype, then:
1. Offline kiosk: installable app, punches saved until the server confirms them,
   and late marks (more than 15 minutes after shift start)
2. Correction requests
3. Missed clock-out alert by Telegram
4. Cutoff export (CSV or Excel), with offset of late and half-day hours from overtime
   (pay rules agreed; see API_CONTRACT.md)
5. Leave requests

Added by the owner: bigger logo, smaller app name, and a clock on the kiosk page.

Not included: deployment readiness (Dockerfile, single-port serving), skipped by the owner.
Deferred: domain, backups, offline test on the real tablet (after production deployment).

Status: all features built. Next: owner tests, then revisions, then the v1.0.0 tag.

Open revision questions (pay):
- Two shifts on one date, work on approved leave, shifts that overlap the next day:
  pay stays pending.
- Settled by the owner: no pay for days not worked; holidays pay the normal daily rate
  (keep all percents at 0).
- Leaving mid-shift and returning is not counted as short.
- Changing settings or backdating a rate changes past cutoffs.
- An auto-closed day from an ended cutoff can stay pending for good.
- The CSV does not show which hours are still pending.

## v1.1: security, before real pay data (built, waiting for merge)
- Login limits, local-only API, owner password change and reset

## Next, after v1.0: deploy to the VPS
- Its own Docker image: Dockerfile, port 3000, database in /data, secrets from environment variables
- Domain and HTTPS, backups, Telegram bot setup
- Offline test on the real tablet

## v1.2: front end redesign (mockups started)
- Material Design 3 (with HIG basics for touch and clarity), cafe look. Mockups first.

## v1.2 (owner go): new design, grouped menu, owner dashboard, printing timesheets
## v1.3 (done, live 2026-12-28)
- Contract and NDA signing on the staff member's own phone, with drawn signature;
  required before they can clock in; printing optional

## v1.4 (done, live 2026-12-28)
- After a waiting clock-in, an unanswered In/Out also holds the next punch (PUNCH-1)

Cancelled by the owner 2026-12-27: the database backup button (a download in the app adds risk).

## Later release (agreed by the owner 2026-12-28, not yet planned)
- Tablet: after a rejected clock-in, do not say it is still waiting
- Hold the going-home punch even when a correction for later that day was approved while
  earlier punches still wait (needs contract wording first)

## Release rules
- Build only what the current milestone needs.
- New ideas go to the backlog. Adding one to a milestone needs the owner's approval.
- Every database change is a migration that keeps existing records.
- A tablet on the previous version can still sync its saved punches after an update.
- Updating the app never clears unsynced data.
- Each release has rollback steps, including the database, in CHANGELOG.md.
- Each release is tagged after the owner merges it.

## Backlog (not approved for any milestone)
- Copy last week's roster (note: copying a week to other weeks already exists)
- Staff availability
- Shift swaps
- Labor cost against sales
- Multiple branches

Older ideas from the sprint board:
- Flag odd punches (early, unscheduled, left open too long)
- Selfie at punch
- Rotating QR scan from staff phones
- Pay rates, breaks (only as far as the Milestone 1 export needs them)
- Forgot-password by email

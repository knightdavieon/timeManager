# Roadmap

## Milestone 1 (v1.0): planning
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

Status: offline kiosk built. Corrections, leave and payroll contract approved.

## Next, after v1.0: deploy to the VPS
- Its own Docker image: Dockerfile, port 3000, database in /data, secrets from environment variables
- Domain and HTTPS, backups, Telegram bot setup
- Offline test on the real tablet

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

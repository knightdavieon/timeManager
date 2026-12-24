# Batch 6 brief: backend worker (offline kiosk)

**Prerequisite:** `API_CONTRACT.md` must contain the "Offline kiosk" section. If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do task B11. Only touch files under `api/`. No new runtime dependencies (use
Node's `crypto`).

## B11 - offline punches
- Implement the "Offline kiosk" section exactly: pinKey on pairing, kiosk
  config, optional id on online punch, sync, late and sync flags, punch issues,
  lastSyncAt and pendingCount.
- Create the key pair once, keep it in the database, and keep it across restarts.
  Never return or log the private key, a PIN or an encrypted PIN.
- A retry, or the same id sent online and then by sync, never punches twice.
- A punch is stored before its id is returned as received. One bad punch must
  not lose or block the others.
- Punching, sync and approval go through the existing queue (`queue.ts`).

## Database
- Add a new migration. Never edit an existing one. It must keep all existing
  records; only add tables and columns (with defaults or nullable), so that the
  v0.9.0 code still runs on the new database.
- Do not break the partial unique index on time_entries (see schema.prisma).
- Test it: apply the old migrations, insert sample records, apply the new one,
  and check the records are unchanged.

## Tests
Duplicates, wrong PIN held, unknown key, inactive staff, future time, unmatched
in and out, auto-closed entry replaced (day and overnight), an out after the due
time held, sync and clock flags at their limits, late at 15 and 16 minutes,
overnight shift, second clock-in of a shift not late, approve, conflict, reject,
already decided, owner-only routes, revoked device, old online punch without id.

Done means: the full API test suite and typecheck pass, and `api/README.md`
notes new setup steps and how to roll this release back, including the database.
Commit on this branch and give me a short summary, tests run, and anything you
were unsure about.

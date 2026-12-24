# Batch 6 brief: frontend worker (offline kiosk)

**Prerequisite:** `API_CONTRACT.md` must contain the "Offline kiosk" section. If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do tasks F11 then F12. Only touch files under `web/`. No new runtime
dependencies: write the service worker and manifest by hand. A test-only
dev dependency for IndexedDB is allowed. Keep mock mode working.

## F11 - offline kiosk (installable app)
- The same web app is installable and opens `/kiosk` with no internet, in the
  production build. Include manifest and icons. The target is an Android tablet.
- Keep the staff list, who-is-in and pinKey for offline use. Already paired
  tablets get pinKey from GET /kiosk/config.
- Offline: pick name, tap In or Out, enter PIN. Say clearly that the punch is
  saved and will be checked later. Never claim the PIN was correct.
- Give each punch one UUID, used for the online try and any later sync. A
  timeout or unclear response means save it.
- Encrypt the PIN before anything is written to storage. Never store or log a
  plain PIN.
- Save punches in IndexedDB. Delete one only when its id is in `received`.
  Keep them through errors, revoked device, re-pairing, reload and app updates.
  Storage upgrades never delete or clear saved punches.
- Sync on start, when the connection returns, and regularly, including an empty
  request as a check-in. Send oldest first, at most 100 at a time.
- Request persistent storage and say if it was refused. Show the unsynced
  count. Warn after 24 hours without a successful sync.
- If a punch cannot be saved, say so plainly. Never show success.
- An app update must not interrupt a punch or lose saved ones.

## F12 - owner screens
- Punch issues: list, approve, reject, with plain reasons and the conflict error.
- Timesheet: show late with minutes, sync gap and wrong-clock marks, and punch
  and received times.
- Devices: last sync and unsynced count.

Display times in Asia/Manila. Do not add API routes or change the contract.
Add focused tests. Done means: `npm run build`, typecheck and the test suite
pass, and `web/README.md` notes how to try offline use. Offline use needs HTTPS
or localhost. Commit on this branch and give me a short summary, tests run, what
you could not check, and anything you were unsure about.

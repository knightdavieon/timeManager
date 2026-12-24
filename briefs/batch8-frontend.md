# Batch 8 brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Offline kiosk: saved answers". If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do tasks F14 then F15. Only touch files under `web/`. No new dependencies. Keep
mock mode working and follow the new rules there too.

## F14 - saved answers
- Punch issues: after PUNCH_CONFLICT on a NO_ACTION punch, reload the list, show
  the saved In or Out, and say it was saved but not applied yet, and what to do
  next. The owner can change it while the punch is open.

## F15 - screen changes
- Make the cafe logo clearly bigger and the "TimeManager" name a little smaller,
  wherever they show together. It must still fit a phone and the tablet.
- Kiosk clock-in page: show a large live clock with the date, in Asia/Manila,
  from the tablet's time. It must work offline.

Done means: tests, typecheck and build pass. Commit and report briefly.

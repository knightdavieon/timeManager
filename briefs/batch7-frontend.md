# Batch 7 brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Offline kiosk: additions". If not,
report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do task F13. Only touch files under `web/`. No new dependencies. Keep mock mode.

## F13 - unanswered punches and no overlaps
- When a punch must be saved and In or Out is not yet known, store it at once as
  "unknown", with the PIN already encrypted. An answer sets the action. Do not
  sync it while the question is showing. Timeout, reload or closing the page
  leaves it saved as "unknown", and it syncs later. Say it was saved for the
  owner to check, never "not saved". Only the action may ever be changed.
- Punches already saved by the current version must still sync.
- Punch issues: show the NO_ACTION and OVERLAP reasons in plain words. For an
  unknown action, the owner picks In or Out before approving.
- Before approving an "in", if that person has a held "out" after it, say that
  it may be approved too, with its time and reason (including a wrong PIN).
- Show a plain message for PUNCH_CONFLICT.

Done means: tests, typecheck and build pass. Commit and report briefly.

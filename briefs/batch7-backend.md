# Batch 7 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Offline kiosk: additions". If not,
report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do tasks B12 then B13. Only touch files under `api/`. No new dependencies.

## B12 - unanswered punches and no overlaps
- Implement "Offline kiosk: additions" exactly. The overlap rule covers every
  path that opens, closes or auto-closes an entry. Entries may touch (one ends
  when the next starts). An open entry must never run over a later one.
- Test the four-punch case in any order and across two sync requests.

## B13 - missed clock-out alert by Telegram (no API change)
- 2 hours after a shift's scheduled end, if the person clocked in for that shift
  and the entry is still open or was auto-closed, send one message with name,
  shift and clock-in time (Manila). No clock-in means no alert.
- Send to every chat id in `TELEGRAM_CHAT_IDS` (comma separated) using
  `TELEGRAM_BOT_TOKEN`. If either is unset, alerts are off and the app runs
  normally. Add both, empty, to `.env.example`. Never log the token.
- If any active (not revoked) tablet has not synced since the shift ended, or
  has unsynced punches, say the alert may be wrong.
- Never send the same alert twice, including after a restart. Retry failed
  sends. Only look at shifts that ended in the last 24 hours.
- A send must never block or delay punches.
- Tests use a fake sender. Never call Telegram or use a real token.

## Database
New migration only; never edit an existing one. Keep all records; only add, so
the previous release still runs. Keep the partial unique index on time_entries.

Done means: full test suite, typecheck and build pass; `api/README.md` explains
creating the bot, finding chat ids, and rolling back. Commit and report briefly.

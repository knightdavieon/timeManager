# Batch 8 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Offline kiosk: saved answers". If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.

Do task B14. Only touch files under `api/`. No new dependencies.

## B14 - saved answers
- Implement "Offline kiosk: saved answers" exactly.
- Test: two unanswered punches before an existing entry, answered in either
  order, end as one applied pair; changing a saved answer; approve with no
  action after one was saved; a conflict changes no time entry.
- Any database change is a new migration that keeps existing records.

Done means: tests, typecheck and build pass. Commit and report briefly.

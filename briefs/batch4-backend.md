# Batch 4 brief: backend worker

**Prerequisite:** Do not begin implementation until the owner has manually
updated `API_CONTRACT.md` with the approved Batch 4 rules. If the contract does
not contain them, report the missing prerequisite and stop. Read CLAUDE.md,
API_CONTRACT.md and SPRINT_BOARD.md first.

Do tasks B7 then B8. Only touch files under `api/`.

## B7 — staff-account safety

Implement the approved contract rules:

- When an owner resets a **staff** password with `PUT /staff/:id/password`,
  invalidate all existing sessions for that staff member. Their new password
  must work; their old password and old bearer tokens must not work.
- Refuse `active:false` for a staff member who has an open time entry. Return
  `STAFF_CLOCKED_IN` (400) and leave the account unchanged.
- Preserve existing rules: an owner cannot deactivate themselves; inactive
  staff cannot log in, use existing bearer tokens, or punch.
- Use the contract's approved error codes exactly. Never log or return a
  password, PIN, hash, or token.
- Add focused tests for owner reset session invalidation, staff self-password
  change behavior, clocked-in deactivation refusal, and the unchanged existing
  security checks.

## B8 — reliable time-record boundaries

Implement the approved contract rules:

- Automatically close an open entry without an owner-scheduled overnight shift
  at the first midnight Asia/Manila after clock-in. Record that Manila midnight
  as UTC and mark the entry `autoClosed: true`.
- For an owner-scheduled shift that crosses Manila midnight, allow the entry to
  remain open until 60 minutes after the scheduled end. If it is still open,
  close it at the scheduled end (not the end of the grace period) and mark it
  `autoClosed: true`.
- The process must be safe to run more than once and must catch up after a
  server restart, so a missed scheduled moment does not leave an entry open.
  Do not add an external service or new infrastructure. Keep the design safe
  for the documented application deployment; report any multi-server limit.
- Treat filters as full Manila calendar-day boundaries when the app sends
  them: include `from`, exclude `to`.
- For overnight time entries, split counted minutes across the affected Manila
  calendar days in timesheet totals. The original entry remains one entry with
  its actual clock-in and clock-out times.
- Add `autoClosed` to serialized time-entry responses and make date/filter
  behavior match the revised contract.
- Add focused tests for midnight closure, rerunning/catch-up safety, Manila
  range boundaries, overnight totals, and preservation of original times.

Done means: all Batch 4 contract rules work, the full API test suite passes,
and the server's handling of automatic closure is documented in `api/README.md`.
Commit on this branch and give me a short summary, tests run, and anything you
were unsure about.
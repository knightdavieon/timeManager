# Batch 5 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain the "Bulk shifts" and "Logo"
sections. If not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and
SPRINT_BOARD.md first.

Do tasks B9 then B10. Only touch files under `api/`.

## B9 - bulk shifts
- Implement the four "Bulk shifts" routes exactly as the contract says,
  owner only.
- Preview and save must use the same logic, so the preview matches the result.
- Saving is all or nothing.
- Add focused tests for: preview saves nothing, past shifts untouched, today's
  shifts included, duplicates skipped, overnight times, Manila dates and
  weekdays, the 184-day limit, inactive staff, staff role refused, and rollback
  when a save fails.

## B10 - logo
- Implement the three "Logo" routes exactly as the contract says.
- Store the logo in the database with a Prisma migration. Do not break the
  partial unique index on time_entries (see schema.prisma).
- Check that the file contents really are PNG or JPEG, not only the stated type.
- The logo upload needs a request size limit above the current 100kb. Raise it
  for that route only.
- Add focused tests for owner-only upload and removal, public viewing, replace,
  wrong type, too large, and no logo.

Done means: both tasks match the contract, the full API test suite passes, and
`api/README.md` notes any new setup step. Commit on this branch and give me a
short summary, tests run, and anything you were unsure about.

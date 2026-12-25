# Batch 9 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Corrections, payroll, leave". If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.
Only touch files under `api/`. No new runtime dependencies.

## B15 - correction requests
Contract "Correction requests". Name + PIN, same lockout as punching, current cutoff
only (day 1-15, 16-end, Manila). Keep the original values and history.

## B16 - leave requests
Contract "Leave requests (unpaid only)". Name + PIN, same lockout. Never log PINs.

Database: new migrations only; keep all records; only add, so the previous release
still runs. Keep the partial unique index on time_entries. Money is integer centavos.
Done means: tests, typecheck and build pass, and `api/README.md` says how to roll
back. Commit and report briefly, including anything the contract leaves unclear.

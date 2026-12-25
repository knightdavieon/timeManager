# Batch 10 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Corrections, payroll, leave". If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.
Only touch files under `api/`. No new runtime dependencies.

## B17 - pay settings, holidays, rates
## B18 - cutoff report, short-time decisions, CSV export
Follow "Settings", "Day rules" and "Cutoff report and export" exactly. Owner only.
Test each day rule at its limits (59 and 60 min overtime, rounding in 30s, offset
order, flat overtime pay after offset, overnight shift, night hours, holiday on a
rest day, missed day, pending days, rate change mid-history). The CSV has no money;
guard against spreadsheet formulas in names. Do not invent pay rules: report gaps.

Database: new migrations only; keep all records; only add, so the previous release
still runs. Keep the partial unique index on time_entries. Money is integer centavos.
Done means: tests, typecheck and build pass, and `api/README.md` says how to roll
back. Commit and report briefly, including anything the contract leaves unclear.

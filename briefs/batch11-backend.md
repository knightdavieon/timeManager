# Batch 11 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Rest day pay" and batch 10 must be
in your branch. If not, report it and stop. Read CLAUDE.md and API_CONTRACT.md first.
Only touch files under `api/`. No new dependencies. Do not change the contract.

## B20 - rest day pay
Implement "Rest day pay" exactly. Test at 0, 1, 239, 240, 479 and 480 minutes, with a
percent, night pay, decision limits, replacing a decision, and a decision that lapses.
New migration only; keep all records; only add, so the previous release still runs.
Done means: tests, typecheck and build pass, rollback noted in `api/README.md`.
Commit and report briefly.

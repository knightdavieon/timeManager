# Batch 9b brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Correction requests: choosing what
is replaced" and batch 9 must be in your branch. If not, report it and stop. Read
CLAUDE.md and API_CONTRACT.md first. Only touch files under `api/`. No new dependencies.

## B19 - owner picks what a correction replaces
Implement the section exactly; it replaces the automatic choice of entry. All or
nothing, through the existing queue. Replaced values must survive in the request's
history, also for requests approved before this change. Never edit an old
migration; keep all records; only add, so the previous release still runs.
Test: forgotten clock-in with a stray evening record, several replaced at once, an
open record, another person's id, overlap with an unchosen record.

Done means: tests, typecheck and build pass, rollback noted in `api/README.md`.
Commit and report briefly.

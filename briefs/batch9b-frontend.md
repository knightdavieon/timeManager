# Batch 9b brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Correction requests: choosing what
is replaced" and batch 9 must be in your branch. If not, report it and stop. Read
CLAUDE.md and API_CONTRACT.md first. Only touch files under `web/`. No new dependencies.

## F20 - pick records when approving
Requests page: show the day's records with Manila times; the owner ticks which the
correction replaces (nothing ticked means add). Confirm in plain words what will be
removed and added. Show replaced values on decided requests. Keep mock mode in step.

Done means: tests, typecheck and build pass. Commit and report briefly.

# Batch 9 brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Corrections, payroll, leave". If
not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md first.
Only touch files under `web/`. No new runtime dependencies.

## F16 - kiosk requests
Kiosk: file a correction or a leave request with name, PIN and reason. Needs
internet: say so when offline, and never store the PIN.

## F17 - owner review
Lists to approve or reject corrections and leave; show original and requested
times, and a plain conflict message.

Keep mock mode working. Show Manila dates and times. Show money as pesos.
Done means: tests, typecheck and build pass. Commit and report briefly, including
anything the contract leaves unclear.

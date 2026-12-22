# Batch 4 brief: frontend worker

**Prerequisite:** Do not begin implementation until the owner has manually
updated `API_CONTRACT.md` with the approved Batch 4 rules. If the contract does
not contain them, report the missing prerequisite and stop. Read CLAUDE.md,
API_CONTRACT.md and SPRINT_BOARD.md first.

Do tasks F6 then F7. Only touch files under `web/`.

Build against the revised contract. Use mock data until the backend is ready,
while keeping the real API path usable. Display all times in Asia/Manila. Do
not add API routes or change the contract.

## F6 — clear safety messages

- After an owner resets a staff password, show a plain confirmation that the
  staff member was signed out of other sessions.
- When deactivation is refused because the person is clocked in, show:
  “This person is still clocked in. Clock them out first.” Keep the person
  active and make the next action clear.
- On the kiosk pairing screen, show distinct, non-technical messages for an
  incorrect, expired, and already-used pairing code. Each message should tell
  the user to ask the owner for a new code when appropriate.
- Make date filters clearly select Manila calendar days, and label an overnight
  shift as continuing into the next day.

## F7 — owner exception review

- In owner timesheets and staff-hour views, clearly identify entries returned
  with `autoClosed: true`. Use a short label such as “Automatically closed at
  midnight — review needed.”
- Keep the original clock-in/out times visible. Do not add editing or manual
  correction in this batch.
- Ensure totals and date-range labels make clear that overnight work is
  allocated across the affected Manila days by the server.
- Add focused frontend tests for the safety messages, pairing-code messages,
  auto-closed entry label, and overnight/date-range presentation.

Done means: `npm run dev` shows the approved safety and review states,
`npm run build` and the test suite pass, and no password, PIN, or device token
is displayed or retained after use. Commit on this branch and give me a short
summary, tests run, and anything you were unsure about.
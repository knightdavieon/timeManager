# Batch 3 brief: frontend worker
You're the frontend worker. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md.
Do tasks F4 then F5. Only touch files under `web/`.

Build against the contract and use mock data until the backend is ready, while
keeping the real API path usable. Display all times in Asia/Manila. Do not add
API routes or change the contract.

For F4, build clear owner screens:
- A shift calendar or schedule view that lets owners view, create, edit and
  delete shifts through the contract's `/shifts` endpoints. Include staff,
  start/end time and optional note. Keep dates and times easy to understand.
- A timesheet screen that uses `GET /timesheet`, has date and staff filters,
  shows each person's entries and total minutes, and handles an open entry
  clearly.
- A devices screen: list devices, create/show the single-use pairing code and
  its expiry, and revoke a device. Do not display a device token.
- A staff screen: list and add staff, edit details, set a 4–6 digit PIN,
  deactivate a staff member, and reset their password. Use safe confirmation
  before deactivation or password reset; never show or retain passwords or
  PINs after submission.

For F5, build simple staff self-service screens:
- My shifts, using the staff's own data from `/shifts`.
- My hours, read-only, using `/me/entries` and `/me/clock-status`, with date
  filtering and a clear current clocked-in state.
- Change my password using `/me/password`, with current password, new
  password, confirmation, and plain-language success/error states. Clear all
  password fields after submission.

Respect owner and staff role routing so each role sees only its own screens.
Add focused frontend tests for the new important flows and error states.
Done means: `npm run dev` gives owners the shift, timesheet, devices and staff
screens, and gives staff their shifts, hours and password-change screens;
`npm run build` and the test suite pass. Commit on this branch and give me a
short summary, plus anything you were unsure about.
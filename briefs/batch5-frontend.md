# Batch 5 brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain the "Bulk shifts" and "Logo"
sections. If not, report it and stop. Read CLAUDE.md, API_CONTRACT.md and
SPRINT_BOARD.md first.

Do tasks F8, F9, then F10. Only touch files under `web/`.

Build against the contract. Use mock data until the backend is ready, while
keeping the real API path usable. Display all times in Asia/Manila. Do not add
API routes or change the contract.

## F8 - name and colours
- Show "TimeManager" everywhere the app name appears on screen, including the
  browser tab. Do not rename packages, folders or storage keys.
- Use warm peach / cafe pastel colours across owner, staff, login and kiosk
  screens. Keep text and buttons easy to read (WCAG AA contrast).

## F9 - logo
- Add an owner settings screen to upload, replace and remove the logo.
- Show the logo on the login, kiosk and signed-in screens. With no logo, or if
  it fails to load, show the app name only.
- Show plain messages for a wrong file type or a file over 1 MB.

## F10 - bulk scheduling (owner)
- Add shifts in bulk: staff, date range, weekdays, start and end time, note.
- Copy a week to other weeks, for one staff member or everyone.
- Change times, or delete, one staff member's shifts over a date range.
- Every action shows a preview first: how many shifts, which ones, and which
  are skipped and why. Nothing is saved until the owner confirms. Changing the
  form clears the preview.
- Say plainly that only today and later shifts are affected, and that bulk
  change and delete include today's shifts already started.

Add focused tests for each. Done means: `npm run dev` shows the new screens,
`npm run build` and the test suite pass. Commit on this branch and give me a
short summary, tests run, and anything you were unsure about.

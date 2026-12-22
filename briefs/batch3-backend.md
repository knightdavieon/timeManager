# Batch 3 brief: backend worker
You're the backend worker. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md.
Do tasks B4 then B5. Only touch files under `api/`.

For B4, implement shifts, timesheets and a staff member's own clock data
exactly as the contract says:
- Implement owner-only shift create, read, update and delete. A shift has
  `id`, `staffId`, `start`, `end`, and an optional `note`. Store and return
  times as ISO 8601 UTC. Reject invalid data such as a missing staff member or
  an end time not after the start time, using the project's existing error
  style; do not invent contract routes.
- `GET /shifts?from=&to=&staffId=`: an owner can see all shifts or filter by
  staff member; a staff user sees only their own shifts even if they supply a
  different `staffId`.
- Implement owner-only `GET /timesheet?from=&to=&staffId=`. Return the
  contract shape: each staff member with their name, matching time entries and
  `totalMinutes`. Be consistent and document in the README how open entries
  are treated in the total.
- Implement `GET /me/clock-status` and `GET /me/entries?from=&to=` for any
  logged-in user. Return only that user's data.
- Add focused tests for roles, filtering, date ranges, CRUD, staff isolation,
  and total-minute calculations.

For B5, complete staff and account security exactly as the contract says:
- Implement `PUT /staff/:id` for owner updates and deactivation. An owner
  cannot deactivate themselves. An inactive staff member stays in history but
  is hidden from the kiosk.
- Implement owner PIN setting (`PUT /staff/:id/pin`, 4–6 digits and stored
  hashed), owner password reset (`PUT /staff/:id/password`), and logged-in
  users changing their own password (`PUT /me/password`). Never return or log
  passwords, PINs, or their hashes.
- Enforce inactive-user protection consistently: inactive accounts cannot log
  in or use a bearer token, and cannot punch. Use `ACCOUNT_DISABLED` (401) for
  token requests as the contract requires; preserve the kiosk's specified
  `STAFF_INACTIVE` behavior for kiosk punch requests.
- Add focused tests for all security and role rules, including password change
  failures and deactivation.

Done means: all B4 and B5 contract endpoints work with the right role and
privacy rules, all new logic is tested, and the full API test suite passes.
Commit on this branch and give me a short summary, plus anything you were
unsure about.
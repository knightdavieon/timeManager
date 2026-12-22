# Batch 2 brief: frontend worker
You're the frontend worker. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md.
Do task F3. Only touch files under `web/`.

Build the `/kiosk` page for a shared cafe tablet. Follow API_CONTRACT.md
exactly and keep the normal staff/owner app separate from the kiosk flow.

The page needs:
- A pairing screen that sends the pairing code and tablet name to
  `POST /devices/pair`, then keeps the returned device token out of the UI and
  uses it as `X-Device-Token` for kiosk calls.
- A staff name picker powered by `GET /kiosk/staff`; it should only show the
  names the API supplies.
- A PIN pad that submits the chosen staff ID and PIN to `POST /kiosk/punch`.
  Do not log or display the PIN after entry.
- A clear punch result showing the staff name, whether they clocked in or out,
  and the time returned by the server. Display times in Asia/Manila.
- A who-is-in list powered by `GET /kiosk/who-is-in`, with each name and since
  time shown in Asia/Manila. Refresh it after a punch and provide an obvious
  way to refresh it.
- Plain-language error states for the contract errors, especially wrong PIN,
  temporary lockout, revoked or unpaired device, and inactive staff. Do not
  invent API routes or change the contract.

Build against the contract and use mock data until the backend is ready, while
keeping the real API path usable. Done means: `npm run dev` can show the
pairing screen and a paired kiosk can pick a staff member, enter a PIN, see a
punch result, and see who is currently in. Commit on this branch and give me a
short summary, plus anything you were unsure about.
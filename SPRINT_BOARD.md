# Sprint board
Current batch: B1, B2, F1, F2

## To do
- [ ] B1 (backend) Scaffold api/: Express + TypeScript, Prisma + SQLite, schema (users with an active flag, shifts, time_entries), GET /api/health, test setup, seed one owner account
- [ ] B2 (backend) Auth: POST /api/auth/login, GET /api/me, owner/staff role middleware, owner-only POST and GET /api/staff
- [ ] F1 (frontend) Scaffold web/: Vite + React + TypeScript, routing, API client following API_CONTRACT.md, mock-data mode
- [ ] F2 (frontend) Login page and role-based routing (owner dashboard vs staff home)

## Next batch
- [ ] B3 (backend) Kiosk: devices table, pairing code and pair endpoints, staff PIN endpoint, kiosk staff list (active only), punch with lockout, who-is-in
- [ ] B4 (backend) Shifts CRUD, GET /api/timesheet, GET /api/me/clock-status and /api/me/entries
- [ ] B5 (backend) Staff management: PUT /api/staff/:id (deactivate), owner password reset, change own password, inactive checks on login, token and punch
- [ ] F3 (frontend) /kiosk page: pairing screen, staff name picker, PIN pad, punch result, who-is-in list
- [ ] F4 (frontend) Owner screens: shift calendar, timesheet table, devices (pairing code, revoke), staff list (add, set PIN, deactivate, reset password)
- [ ] F5 (frontend) Staff screens: my shifts, my hours (read-only), change my password

## In progress
## Review
## Done

## Later (not in v1)
- [ ] Owner manual correction of missed or wrong punches
- [ ] Flag odd punches (early, unscheduled, left open too long)
- [ ] Selfie at punch
- [ ] Rotating QR scan from staff phones
- [ ] CSV export, pay rates, breaks, shift swaps, notifications
- [ ] Forgot-password by email

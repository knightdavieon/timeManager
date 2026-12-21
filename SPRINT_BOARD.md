# Sprint board
Current batch: 2 (not started)

## To do (batch 2)
- [ ] B3 (backend) Kiosk: devices table, pairing code and pair endpoints, staff PIN endpoint, kiosk staff list (active only), punch with lockout, who-is-in
- [ ] B6 (backend) Refuse to start the server (outside tests) if JWT_SECRET is missing, shorter than 32 characters, or still the example placeholder
- [ ] F3 (frontend) /kiosk page: pairing screen, staff name picker, PIN pad, punch result, who-is-in list

## To do (batch 3)
- [ ] B4 (backend) Shifts CRUD, GET /api/timesheet, GET /api/me/clock-status and /api/me/entries
- [ ] B5 (backend) Staff management: PUT /api/staff/:id (deactivate), owner password reset, change own password, inactive checks on login, token and punch
- [ ] F4 (frontend) Owner screens: shift calendar, timesheet table, devices (pairing code, revoke), staff list (add, set PIN, deactivate, reset password)
- [ ] F5 (frontend) Staff screens: my shifts, my hours (read-only), change my password

## In progress
## Review

## Done
- [x] B1 (backend) Scaffold api/, Prisma + SQLite schema, health endpoint, tests, owner seed
- [x] B2 (backend) Login, GET /api/me, role middleware, owner-only staff endpoints
- [x] F1 (frontend) Scaffold web/, routing, API client with mock mode
- [x] F2 (frontend) Login page and role-based routing

## Later (not in v1)
- [ ] Owner manual correction of missed or wrong punches
- [ ] Flag odd punches (early, unscheduled, left open too long)
- [ ] Selfie at punch
- [ ] Rotating QR scan from staff phones
- [ ] CSV export, pay rates, breaks, shift swaps, notifications
- [ ] Forgot-password by email

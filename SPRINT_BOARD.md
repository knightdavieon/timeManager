# Sprint board
Current batch: 3 (not started)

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
- [x] B3 (backend) Kiosk devices, pairing, staff PIN, kiosk staff list, punch lockout, who-is-in
- [x] B6 (backend) Refuse unsafe JWT_SECRET outside tests
- [x] F3 (frontend) /kiosk pairing, staff picker, PIN pad, punch result, who-is-in
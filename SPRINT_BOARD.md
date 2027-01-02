# Sprint board
Current batch: v1.5 (locks, owners, employee links, personal details)

## To do
- [x] B26 (backend) v1.5 server, passed QA
- [x] F32 (frontend) v1.5 screens, passed QA
- [ ] Owner: offline test on the real tablet before the v1.5 live update
- [x] B24 (backend) Documents, signing, clock-in rule
- [x] F29 (frontend) Staff signing on their phone
- [x] F30 (frontend) Owner documents, signed copies

## In progress
## Review
- [ ] F24 (frontend) Apply the chosen design
- [ ] F25 (frontend) Grouped side menu
- [ ] F26 (frontend) Owner dashboard
- [ ] F27 (frontend) Print timesheets
- [ ] F28 (frontend) Wood strip fix, compact desktop, packed dashboard cards

## Done
- [x] B20 (backend) Rest day full, half and undecided pay
- [x] F21 (frontend) Rest day pay decisions
- [x] B19 (backend) Owner picks what a correction replaces
- [x] F20 (frontend) Pick records when approving a correction
- [x] B17 (backend) Pay settings, holidays, daily rates
- [x] B18 (backend) Cutoff report, short-time decisions, CSV export
- [x] F18 (frontend) Owner pay settings, holidays, rates
- [x] F19 (frontend) Cutoff report
- [x] B15 (backend) Correction requests
- [x] B16 (backend) Leave requests
- [x] F16 (frontend) Kiosk correction and leave requests
- [x] F17 (frontend) Owner review of requests
- [x] B14 (backend) Save In/Out answers on unanswered punches
- [x] F14 (frontend) Show and change saved answers
- [x] F15 (frontend) Bigger logo, smaller name, clock on the kiosk
- [x] B12 (backend) Unanswered punches saved for review; no overlapping hours
- [x] B13 (backend) Missed clock-out alert by Telegram
- [x] F13 (frontend) Save unanswered punches; review screen for them
- [x] B11 (backend) Offline punches: sync, PIN check, punch issues, late and sync flags
- [x] F11 (frontend) Installable offline kiosk with saved punches
- [x] F12 (frontend) Owner screens: punch issues, late and sync marks, last sync
- [x] B9 (backend) Bulk shifts: add, copy week, change times, delete, with preview
- [x] B10 (backend) Logo upload, view and removal
- [x] F8 (frontend) Rename to TimeManager and warm peach colours
- [x] F9 (frontend) Owner logo setting and logo on screens
- [x] F10 (frontend) Bulk scheduling screens
- [x] B7 (backend) Staff-account safety: invalidate staff sessions after an owner password reset; block deactivation while clocked in
- [x] B8 (backend) Time-record safeguards: midnight Manila auto-close with `autoClosed`, restart catch-up, Manila range boundaries, overnight totals
- [x] F6 (frontend) Safety messages: reset-session confirmation, clocked-in deactivation block, distinct pairing-code errors, Manila dates and overnight labels
- [x] F7 (frontend) Owner exception review: identify auto-closed entries and explain overnight/date-range totals; no editing in this batch
- [x] B1 (backend) Scaffold api/, Prisma + SQLite schema, health endpoint, tests, owner seed
- [x] B2 (backend) Login, GET /api/me, role middleware, owner-only staff endpoints
- [x] F1 (frontend) Scaffold web/, routing, API client with mock mode
- [x] F2 (frontend) Login page and role-based routing
- [x] B3 (backend) Kiosk devices, pairing, staff PIN, kiosk staff list, punch lockout, who-is-in
- [x] B6 (backend) Refuse unsafe JWT_SECRET outside tests
- [x] F3 (frontend) /kiosk page: pairing screen, staff name picker, PIN pad, punch result, who-is-in list
- [x] B4 (backend) Shifts CRUD, timesheet, own clock status and entries
- [x] B5 (backend) Staff management, password flows, inactive checks
- [x] F4 (frontend) Owner screens: shifts, timesheet, devices, and staff management
- [x] F5 (frontend) Staff screens: my shifts, hours, and password change

## v1.3 (done, live 2026-12-28 as part of v1.4.0)
- [x] B24 (backend) Documents and signing: SIGN-1 to SIGN-8
- [x] F29 (frontend) Staff signing on their phone: SIGN-3, SIGN-6
- [x] F30 (frontend) Owner documents, job details, signed list, messages: SIGN-1, 2, 4, 5, 7

## v1.4 (done, live 2026-12-28)
- [x] B25 (backend) Hold the punch after an unanswered one: PUNCH-1, SAFE-1
- [x] F31 (frontend) True reason on Punch issues: PUNCH-1 item 3

## Later (not in v1)
- [ ] Owner correction of missed or wrong punches, with an audit trail
- [ ] Flag odd punches (early, unscheduled, left open too long)
- [ ] Selfie at punch
- [ ] Rotating QR scan from staff phones
- [ ] CSV export, pay rates, breaks, shift swaps, notifications
- [ ] Forgot-password by email
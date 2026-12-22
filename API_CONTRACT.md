# API contract (v1)
Base path: /api. JSON only. Auth: header "Authorization: Bearer <token>".
Kiosk endpoints use header "X-Device-Token: <deviceToken>" instead.
Errors: { "error": { "code": "STRING_CODE", "message": "text" } }
Roles: "owner", "staff". Times are ISO 8601 UTC.
Inactive users get ACCOUNT_DISABLED (401) on any token request.
Passwords: minimum 8 characters. Never return or log passwords, hashes, PINs, or device tokens.
User: { id, name, email, role, active }

## Auth
- POST /auth/login  { email, password } -> { token, user: { id, name, role } }

## Own account (any logged-in user)
- GET /me -> user
- PUT /me/password  { currentPassword, newPassword } -> 204
- GET /me/clock-status -> { clockedIn: boolean, since: string | null }
- GET /me/entries?from=&to= -> [ time entry ]

## Staff (owner only)
- POST /staff  { name, email, password } -> user
- GET  /staff -> [ user ]
- PUT  /staff/:id  { name?, email?, active? } -> user
  active:false deactivates: hidden from kiosk, cannot log in, history is kept. An owner cannot deactivate themselves.
- PUT  /staff/:id/pin  { pin } -> 204   (4 to 6 digits, stored hashed)
- PUT  /staff/:id/password  { newPassword } -> 204   (owner resets a staff password)

## Kiosk devices (owner only, except pair)
- POST   /devices/pairing-code -> { code, expiresAt }   (single use, expires in 10 minutes)
- GET    /devices -> [ { id, name, createdAt, lastSeenAt, revoked } ]
- DELETE /devices/:id -> 204   (revokes the device)
- POST   /devices/pair  { code, name } -> { deviceToken }   (no auth, called by the tablet)

## Kiosk (requires X-Device-Token)
- GET  /kiosk/staff -> [ { id, name } ]    (active staff only, for the name picker)
- GET  /kiosk/who-is-in -> [ { name, since } ]
- POST /kiosk/punch  { staffId, pin } -> { staffName, action: "in" | "out", at }
  Toggles: clocks in if not clocked in, otherwise out. Time comes from the server.
  Errors: INVALID_PIN (401), TOO_MANY_ATTEMPTS (429, lockout after 5 failures in 5 minutes per device),
  DEVICE_NOT_PAIRED (401), DEVICE_REVOKED (401), STAFF_INACTIVE (403).
- Time entry: { id, userId, clockIn, clockOut | null, deviceId }

## Shifts
- GET    /shifts?from=&to=&staffId=  (owner: all or by staffId; staff: own only)
- POST   /shifts  { staffId, start, end, note? }  (owner)
- PUT    /shifts/:id  (owner)
- DELETE /shifts/:id  (owner)
- Shift: { id, staffId, start, end, note }

## Timesheet (owner only)
- GET /timesheet?from=&to=&staffId= -> [ { staffId, name, entries: [time entry], totalMinutes } ]

## Time ranges and overnight work
- `from` and `to` are ISO 8601 UTC timestamps.
- When the app filters by a calendar date, it sends the matching
  Asia/Manila day boundaries as UTC timestamps.
- A range includes `from` and excludes `to`.
- Timesheet totals count only the portion of a time entry inside the requested
  range.
- When an entry crosses a Manila calendar midnight, its minutes are allocated
  across the affected Manila calendar days in timesheet totals.
- A scheduled overnight shift is shown on the schedule day where it starts and
  is marked as continuing overnight.

## Open time entries
- Time entry:
  `{ id, userId, clockIn, clockOut | null, deviceId, autoClosed: boolean }`
- An open entry without an owner-scheduled overnight shift is automatically
  closed at the first Asia/Manila midnight after `clockIn`.
- For an owner-scheduled shift that crosses Manila midnight, the entry may
  remain open until 60 minutes after the scheduled end.
- If that overnight entry remains open after the grace period, it is
  automatically closed with `clockOut` equal to the scheduled shift end.
- Every automatic closure sets `autoClosed: true`.
- Automatic closure must be safe to rerun and must catch up after a server
  restart.

## Staff changes
- `PUT /staff/:id { name?, email?, active? } -> user`
  - `active:false` is refused when the staff member has an open time entry.
    Error: `STAFF_CLOCKED_IN` (400).
  - An owner cannot deactivate themselves.
    Error: `CANNOT_DEACTIVATE_SELF` (400).
- `PUT /staff/:id/password { newPassword } -> 204`
  - When an owner resets a staff password, all bearer tokens issued to that
    staff member before the reset become invalid.

## Kiosk device pairing
- `POST /devices/pair { code, name } -> { deviceToken }`
  - Errors:
    - `PAIRING_CODE_INVALID` (400)
    - `PAIRING_CODE_EXPIRED` (400)
    - `PAIRING_CODE_USED` (400)

## Additional errors
- `INVALID_CURRENT_PASSWORD` (400)
  - The current password supplied to `PUT /me/password` is incorrect.
- `CANNOT_DEACTIVATE_SELF` (400)
- `STAFF_CLOCKED_IN` (400)
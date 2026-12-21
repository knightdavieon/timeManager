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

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

## Bulk shifts (owner only)
- Dates are Asia/Manila calendar dates "YYYY-MM-DD"; times are Manila "HH:mm".
- All date ranges include both ends and cover at most 184 days.
- Weekdays are 1 (Monday) to 7 (Sunday).
- endTime earlier than startTime means the shift ends the next day.
  Equal times are refused.
- Every request takes preview: boolean (required). true saves nothing;
  false saves all changes together or none.
- Only shifts starting today (Manila) or later are created, changed or
  deleted. Earlier ones are left alone and not listed.
- A duplicate has the same staffId, start and end. It is skipped.

- POST /shifts/bulk
  { staffId, fromDate, toDate, weekdays, startTime, endTime, note?, preview }
  Staff must be active.
- POST /shifts/copy-week
  { sourceWeekStart, targetFromDate, targetToDate, staffId?, preview }
  sourceWeekStart is a Monday and may be in the past. Target dates run from
  a Monday to a Sunday. Copies times and notes to the same weekdays.
  Without staffId, copies all staff. Inactive staff are skipped.
  Existing target shifts are kept.
- POST /shifts/bulk-update
  { staffId, fromDate, toDate, startTime, endTime, preview }
  Changes the times of that staff member's shifts starting in the range.
  A change that would make a duplicate is skipped.
- POST /shifts/bulk-delete
  { staffId, fromDate, toDate, preview }

All four return:
  { preview, shifts: [ { staffId, start, end, note } ],
    skipped: [ { staffId, start, end, reason } ] }
  shifts: what is (or would be) created, changed (new times) or deleted.
  reason: "DUPLICATE" | "STAFF_INACTIVE"
Invalid input: VALIDATION_ERROR (400).

## Logo
- GET /branding/logo (no auth) -> the image, or 404 NOT_FOUND if none
- PUT /settings/logo (owner) { contentType, data } -> 204
  contentType is "image/png" or "image/jpeg"; data is base64.
  Replaces any existing logo. Maximum 1 MB image.
  Errors: LOGO_INVALID (400), LOGO_TOO_LARGE (400)
- DELETE /settings/logo (owner) -> 204

## Offline kiosk

Keys
- POST /devices/pair also returns pinKey: { id, publicKey }.
- GET /kiosk/config (device token) -> { pinKey, serverTime }
- publicKey: RSA-OAEP SHA-256, SPKI, base64. The private key stays on the
  server. encryptedPin is base64.

Online punch
- POST /kiosk/punch keeps working as before. It also accepts an optional
  id (UUID). Repeating an id never creates a second punch; it returns the
  first result. The same id with a different staffId is VALIDATION_ERROR.

Saved punches
- POST /kiosk/punches/sync (device token)
  { sentAt, pendingCount, punches: [ { id, staffId, action: "in"|"out",
    punchedAt, pinKeyId, encryptedPin } ] }  (0 to 100, oldest first)
  -> { received: [ id ] }
- A received id is safely stored, including held and repeated ones. The
  tablet then deletes that punch and its PIN. Otherwise it keeps them,
  with no time limit, also after errors or re-pairing.
- The response never says whether a PIN was correct.
- pendingCount is how many remain on the tablet after this request.
- While punches are saved, the tablet sends them before any new one.
- The server never stores or logs the PIN, encrypted or not, after
  checking it. Sync failures do not count toward the PIN lockout.
- The server keeps accepting every earlier sync format.

Applying a saved punch (in punchedAt order)
- "in" with no open entry opens one. "out" closes the open entry.
- A real "out" replaces an automatic clock-out if it is after clockIn and
  no later than the time that entry was due to close. autoClosed becomes false.
- Otherwise it is held and does not count in hours. Reasons:
  WRONG_PIN, UNMATCHED, STAFF_INACTIVE, FUTURE_TIME, UNKNOWN_KEY.

Times and flags
- Time entry adds clockInReceivedAt, clockOutReceivedAt (null if none),
  flags: [ "SYNC_GAP" | "CLOCK_WRONG" ] and lateMinutes (number or null).
- lateMinutes: set when the first clock-in for a shift is more than
  15 minutes after its scheduled start, counted from the start
  (30 minutes late = 30). Otherwise null, including with no shift.
- SYNC_GAP: a saved punch received more than 1 hour after punchedAt.
- CLOCK_WRONG: sentAt differs from server time by more than 5 minutes.
- Online punches use server time; saved punches use the tablet's time.

Owner review (owner only)
- GET /punch-issues -> [ { id, staffId, staffName, action, punchedAt,
  receivedAt, deviceId, reason, flags, status: "open"|"approved"|"rejected",
  decidedBy, decidedAt } ]
- POST /punch-issues/:id/approve -> 204. Applies the punch. If it does not
  fit the existing entries: PUNCH_CONFLICT (409), and it stays open.
- POST /punch-issues/:id/reject -> 204
- Rejected and approved records are kept. Unknown id: NOT_FOUND (404).
  Already decided: ALREADY_DECIDED (409).

Devices
- GET /devices adds lastSyncAt and pendingCount.

## Offline kiosk: additions

Unanswered In/Out
- In sync, action may also be "unknown". Such a punch is held with reason
  NO_ACTION, unless its PIN is wrong (WRONG_PIN).
- POST /punch-issues/:id/approve accepts { action?: "in"|"out" }. It is
  required when the punch's action is "unknown", otherwise ignored.
  Missing: VALIDATION_ERROR (400).

No overlapping hours
- Time entries of the same person never overlap.
- A saved "in" earlier than an existing entry is held with reason OVERLAP,
  unless its "out" is in the same request and ends no later than that
  entry starts. Then both are applied.
- Any other saved punch that would cause an overlap is held with OVERLAP.
- Approving an "in" that is earlier than an existing entry also approves
  the person's held "out" that follows it and ends before that entry
  starts. With no such "out": PUNCH_CONFLICT (409), and nothing changes.
- Any approval that would cause an overlap returns PUNCH_CONFLICT (409).

## Offline kiosk: saved answers

- For a punch with reason NO_ACTION, POST /punch-issues/:id/approve saves
  the given action on that punch first, even when the approval then returns
  PUNCH_CONFLICT. The punch stays open, shows the saved "in" or "out", and
  nothing changes in the time entries.
- A saved action counts when another approval looks for a held "out".
- While the punch is open, a later approve call may send a different action,
  which replaces the saved one. With no action sent, the saved one is used.
  VALIDATION_ERROR applies only when there is neither.

# Corrections, payroll, leave

Money is in centavos (integers). Dates are Asia/Manila "YYYY-MM-DD".
Settings, rates and review routes are owner only. Kiosk routes need
X-Device-Token and an internet connection, and share the PIN lockout of punching.

## Settings
- GET /pay-settings, PUT /pay-settings
  { cutoffDay: 15, overtimeMinimum: 60, roundingStep: 30,
    nightStart: "22:00", nightEnd: "05:00", overtimePay: 5000,
    nightPayPerHour: 0, restDayPercent: 0, regularHolidayWorkedPercent: 0,
    regularHolidayOffPercent: 0, specialHolidayWorkedPercent: 0 }
  Percents are extra, on top of the daily rate.
- Cutoffs: day 1 to cutoffDay, and the next day to month end.
- GET /holidays?year=, POST /holidays { date, name, type: "regular"|"special" },
  DELETE /holidays/:id
- PUT /staff/:id/rate { dailyRate, effectiveFrom } ; GET /staff/:id/rates
  Earlier rates are kept, so past cutoffs do not change.

## Day rules
- A shift belongs to the date it starts. A day with no shift is a rest day.
- Early arrival does not count.
- Short time: late arrival plus early leaving, rounded down to roundingStep.
- Overtime: time after the scheduled end. Under overtimeMinimum is nothing;
  otherwise counted from the scheduled end, rounded down to roundingStep.
- Offset: overtime in the same cutoff fills short time automatically, before or
  after it, taking the earliest overtime first. Each offset is listed.
- overtimePay is paid once for a day that still has at least overtimeMinimum
  of overtime after offset.
- Short time left after offset is flagged. An owner chooses to pay the full day
  or deduct an amount they enter. Pay shows "pending" until then.
- A missed scheduled day with no punches is unpaid and is not offset.
- An entry that is open, auto-closed, or has an unreviewed punch is flagged
  "needs checking"; that day's pay is pending.
- Work on a rest day or holiday is listed in hours. The daily rate applies,
  plus the matching percent.

## Cutoff report and export
- GET /payroll?from=&to= -> { from, to, unsyncedWarning, staff: [ { staffId,
    name, days: [...], totals: { workedMinutes, shortMinutes, offsetMinutes,
    overtimeMinutes, nightMinutes, restDayMinutes, regularHolidayMinutes,
    specialHolidayMinutes, pay, pending } } ] }
  from and to must be one cutoff.
- POST /payroll/short-decisions { staffId, date, deduct } (0 = pay full day)
- GET /payroll/export?from=&to= -> CSV per person: hours only, no money.
- unsyncedWarning is true if a tablet has not synced since the cutoff ended
  or has unsynced punches.

## Correction requests
- POST /kiosk/corrections { staffId, pin, date, clockIn, clockOut, reason }
  Current cutoff only.
- GET /corrections ; POST /corrections/:id/approve ; POST /corrections/:id/reject
- Approval changes or adds the entry. The original values and the history are
  kept. Overlapping hours are refused (PUNCH_CONFLICT).

## Leave requests (unpaid only)
- POST /kiosk/leave { staffId, pin, fromDate, toDate, reason }
- GET /leave ; POST /leave/:id/approve ; POST /leave/:id/reject
- Approved leave days are unpaid and are not counted as short.

## Corrections, payroll, leave: responses

- POST /kiosk/corrections and POST /kiosk/leave -> 201 { id }
  PIN errors are the same as for punching.
- clockIn and clockOut in a correction are ISO 8601 UTC; both are required.
- GET /corrections -> [ { id, staffId, staffName, date, clockIn, clockOut,
  originalClockIn, originalClockOut, reason, status, createdAt,
  decidedBy, decidedAt } ]
- GET /leave -> [ { id, staffId, staffName, fromDate, toDate, reason,
  status, createdAt, decidedBy, decidedAt } ]
- status: "open"|"approved"|"rejected"
- payroll days: [ { date, shift, entries, workedMinutes, shortMinutes,
  offsetMinutes, overtimeMinutes, leave: boolean, holiday, pay,
  flags: [ "SHORT_UNDECIDED"|"NEEDS_CHECKING" ] } ]
  shift, holiday and pay may be null.
- Successful approve, reject, delete and short decisions -> 204.
  Successful PUT and POST for settings, rates and holidays -> the saved record.
- Errors: VALIDATION_ERROR (400), OUTSIDE_CUTOFF (400), NOT_FOUND (404),
  ALREADY_DECIDED (409), PUNCH_CONFLICT (409)

## Correction requests: choosing what is replaced

- GET /corrections items add dayEntries: [ time entry ], the person's
  records that started on that date or overlap the requested times,
  and replacedEntries: [ { clockIn, clockOut } ].
- POST /corrections/:id/approve requires { replaceEntryIds: [ id ] },
  chosen from dayEntries. An empty list adds the hours as a new record.
- The chosen records are replaced by one record with the requested times.
  They no longer appear in the timesheet or pay. Their old values are
  kept in replacedEntries.
- originalClockIn and originalClockOut are from the earliest replaced
  record, or null if none.
- An id not in dayEntries: VALIDATION_ERROR (400).
- Overlap with a record that was not chosen: PUNCH_CONFLICT (409), and
  nothing changes.

## Rest day pay (a day with no shift)

- Worked 480 minutes or more: the daily rate.
- Worked 240 to 479 minutes: half the daily rate.
- Worked 1 to 239 minutes: the day is flagged "REST_DAY_UNDECIDED" and
  pay is null until an owner decides.
- Worked minutes are the day's total, not rounded.
- restDayPercent and holiday percents apply to the full or half amount.
  Night pay is added as before. There is no overtime on a rest day.
- POST /payroll/rest-day-decisions { staffId, date, pay } (owner) -> 204
  pay is centavos, from 0 up to the full daily rate plus those percents.
  A later decision replaces it. It stops counting if the worked minutes
  change. Errors: VALIDATION_ERROR (400), NOT_FOUND (404).
- Days with a shift are unchanged.

## Auth: login limits

- POST /auth/login returns TOO_MANY_ATTEMPTS (429) after 5 wrong passwords
  in 15 minutes for one email from one address, or 20 wrong passwords in an
  hour for one email from anywhere. While blocked, the right password is
  also refused.

## Documents and signing

- Two documents: "contract" and "nda". Owner: GET /documents,
  PUT /documents/:type { title, text }. Publishing saves a new version.
  Text with unfilled [brackets] is refused.
- Text may use {{name}} {{position}} {{startDate}} {{dailyRate}}.
  Owner sets PUT /staff/:id/employment { position, startDate }.
- Staff: GET /me/documents shows their filled-in text and status.
  POST /me/documents/:type/sign { version, fullName, address,
  signature: PNG, max 200 KB }.
- The exact signed text, signature and time are kept and never change.
  Owner can view and print them.
- After both documents are published, staff who have not signed cannot
  clock in (SIGNATURE_REQUIRED). Clocking out always works.
- A saved offline "in" from someone unsigned is held for owner review
  (NOT_SIGNED), not lost.
- A new version asks staff to sign again only if the owner ticks that
  option when publishing.

## Documents and signing: details

- GET /documents -> [ { type, title, text, version, publishedAt } ]
  Before publishing: the approved starting text, version 0,
  publishedAt null.
- PUT /documents/:type { title, text, requireResign } -> the saved
  document. requireResign is true or false.
- GET /staff/:id/employment -> { position, startDate } (null if unset)
  PUT returns the same.
- GET /me/documents -> [ { type, title, text, version,
  status: "unpublished"|"to_sign"|"signed", signedAt } ]
- POST sign -> 204
- GET /signatures?staffId= (owner) -> [ { id, staffId, staffName, type,
  version, title, text, fullName, address, signature, signedAt } ]
- signature is base64 PNG.
- Errors: VALIDATION_ERROR (400), NOT_FOUND (404),
  VERSION_CHANGED (409), ALREADY_SIGNED (409),
  DETAILS_MISSING (409, position, start date or daily rate not set),
  SIGNATURE_REQUIRED (403)

## Documents and signing: decisions (v1.3)
- Fill-ins: {{name}} (account name), {{position}},
  {{startDate}}, {{employmentType}}, {{dailyRate}}.
  Publishing any other {{...}} is VALIDATION_ERROR;
  the message names it.
- PUT /documents/:type always takes
  { title, text, requireResign }.
- GET/PUT /staff/:id/employment: { position, startDate,
  employmentType: "probationary"|"regular"|"part-time"|null }
- dailyRate is the rate on the signing day (Manila), or on
  the start date if later.
- GET /me/documents also returns revision (string) and
  missing: [field]. A missing value shows as "not set yet".
- POST sign also takes revision. If any filled-in detail or
  the version changed: VERSION_CHANGED (409).
- DETAILS_MISSING only for details that document uses.
- GET /me/signatures -> own signed records, same shape as
  GET /signatures.
- GET /signatures/status (owner) -> [ { staffId, staffName,
  type, status: "signed"|"needs_to_sign", version,
  signedAt } ] for active staff and published documents;
  version and signedAt are null if never signed.
- "Unsigned" for a saved "in" means at punchedAt.
- While a person's "in" is held NOT_SIGNED, their next punch
  with a correct PIN is also held, even if they have signed
  since. This lasts until the time a forgotten clock-out
  would be closed. Online it returns PUNCH_HELD (409):
  "Saved for an owner to review. You are not clocked in."
  It shows as NOT_SIGNED with action "out".
  Only that one punch: once it is held, later punches follow the
  normal rules.
  A saved "in" held this way also counts as a held "in", so the
  punch after it is held too.
  An unanswered punch from someone unsigned at that time counts
  like a held "in": the next punch with a correct PIN is held too.
- Signing never blocks approving held punches or corrections.

## Unanswered punches after a held "in" (v1.4)
Adds to the held "in" rule in "Documents and signing: decisions (v1.3)".
- An unanswered punch that is the person's next punch after a held
  "in" also counts like a held "in", even if they had signed by then:
  the next punch with a correct PIN is held too.
- The same goes for an unanswered punch that comes next after one that
  counts this way. Each one passes the rule on to the next punch.
- An unanswered punch counts this way only while it is open and the
  owner has not answered "out" for it.
- It still counts if the owner has rejected the punch before it, as
  long as that punch was open at the unanswered punch's punchedAt.
- The time limit does not move. It stays that of the held "in" that
  the first of these unanswered punches followed.
- If the person has an open time entry, their next punch closes it as
  usual and is not held.
- A punch with reason WRONG_PIN does not count as the person's punch.
- PUNCH_HELD, its message, the reason NOT_SIGNED and the action "out"
  stay the same.

## v1.5: locks, owners, employee links, personal details
Adds to the sections above and wins where they differ.

### Main owner and owners
- Exactly one account is the main owner. The update picks the owner account made first. Nothing
  in the app changes who it is.
- GET /owners (owner) -> [ { id, name, email, status: "main"|"co_owner"|"removed"|"invited",
  invitationId, expiresAt } ]. invitationId and expiresAt are null except for "invited".
- No owner can change another owner's account through any /staff route:
  CANNOT_CHANGE_OWNER (403). Owners still change their own name and email.
- The user shape does not change.

### Own password check
- Used by invite, remove, restore and PUT /me/password: INVALID_CURRENT_PASSWORD (400). After 5
  wrong ones in 15 minutes for one account: TOO_MANY_ATTEMPTS (429), also for the right one.

### Links
- The secret is in the part of the address after "#", which is not sent to the server or logged:
  /join-owner#<token> and /join#<token>. Tokens are random, at least 128 bits, stored hashed.
- A link works once and for 72 hours. Opening it never uses it up.
- Errors: LINK_INVALID (404), LINK_EXPIRED (410), LINK_USED (410), LINK_CANCELLED (410).
- 20 invalid tokens from one address in 15 minutes: TOO_MANY_ATTEMPTS (429) for invalid ones
  only; a valid link still works.
- POST /links/check (no auth) { token } -> 204 or one of the errors above. It returns no data.

### Co-owners (main owner only, except accept; others get NOT_MAIN_OWNER (403))
- POST /owner-invitations { name, email, password } -> 201 { id, token, code, expiresAt }.
  code is 6 digits. token and code are returned only here. EMAIL_TAKEN (409) if the email has an
  account, an open invitation or a waiting application. A removed co-owner's email:
  OWNER_REMOVED (409).
- DELETE /owner-invitations/:id -> 204. Already accepted: ALREADY_DECIDED (409).
- POST /owner-invitations/accept (no auth) { token, email, code, password } -> 204.
  Wrong email or code: INVITATION_MISMATCH (400); the fifth cancels the invitation.
  EMAIL_TAKEN if the email was taken meanwhile. No account exists before this succeeds.
- POST /owners/:id/remove { password, email } and /owners/:id/restore { password, email } -> 204.
  email must be the co-owner's: EMAIL_MISMATCH (400). The main owner: CANNOT_CHANGE_OWNER.
  Already in that state: 204. Removing ends all their sessions for good and cancels their open
  co-owner invitations. Records are kept. A restored co-owner uses the old password.
- Who invited, cancelled, accepted, removed and restored, and when, is recorded.
  GET /owners/history (owner) -> [ { at, action, by, name, email } ].

### Locks
- GET /locks (owner) -> { tablets: [ { deviceId, name, lockedUntil } ],
  logins: [ { userId, name, email, scope: "one_place"|"everywhere", lockedUntil, wrongTries } ] }
  Only real, active accounts and tablets that are not revoked.
- POST /locks/unlock (owner) { deviceId } or { userId } -> 200 { unlocked: boolean }.
  false when it was no longer locked; nothing is recorded then. Passwords, PINs and limits do
  not change.
- GET /unlocks (owner) -> [ { at, by, kind: "tablet"|"login", name } ]. Records never change.
- Login locks are still lifted by a server restart. Unlock does not lift the own password check.

### Employee links and applications
- POST /employee-links (owner) { label? } -> 201 { id, token, expiresAt }
- GET /employee-links (owner) -> [ { id, label, createdBy, createdAt, expiresAt,
  status: "open"|"waiting"|"approved"|"rejected"|"cancelled"|"expired" } ]
- DELETE /employee-links/:id (owner) -> 204. Already filled in: ALREADY_DECIDED (409).
- POST /join (no auth) { token, requestId, name, email, password, pin, phone, address,
  emergencyName, emergencyPhone } -> 201. The same requestId again also gives 201 and saves
  nothing. EMAIL_TAKEN keeps the link open; the tenth on one link cancels it.
- Field rules: name and emergencyName 1-100 characters; address 1-300; phones 7-20 digits,
  spaces, + or -; password and PIN as elsewhere.
- GET /applications (owner) -> waiting ones: [ { id, label, name, email, phone, address,
  emergencyName, emergencyPhone, sentAt } ]. Never the password or PIN.
- POST /applications/:id/approve (owner) { position, startDate, employmentType, dailyRate }
  -> the new user. All or nothing. The rate starts on startDate. EMAIL_TAKEN (409) leaves it
  waiting. Already decided: ALREADY_DECIDED (409).
- POST /applications/:id/reject (owner) -> 204. Erases the person's details, password and PIN.
  Label, dates and who rejected are kept.
- Before approval there is no user account. Login with the application's email and right
  password: APPROVAL_PENDING (401). A wrong password: INVALID_CREDENTIALS.

### Personal details
- { phone, address, emergencyName, emergencyPhone }, each null if not set.
- GET and PUT /staff/:id/personal (owner). GET /me/personal (own only).
- These fields appear in no other response, export, alert or log.
- POST /staff stays as it is.

### Never return or log
- Adds link tokens, the 6-digit code and personal details to the rule at the top. Token and code
  are returned once, when made.

### Server commands (run by the owner only)
- The first-owner setup command does nothing once any owner exists.
- A read-only command shows which account will be main owner, before the update.
- Another command names a different owner as main owner.
- The password reset command says to restart the server, which lifts a login lock.

### Already in use, now written down
- GET /health. Errors EMAIL_TAKEN (409), INVALID_CREDENTIALS (401), UNAUTHORIZED (401),
  FORBIDDEN (403), INVALID_JSON (400), INTERNAL (500).

## Approved corrections after a held "in" (v1.5)
Adds to the held "in" rules of v1.3 and v1.4.
- A time entry made by an approved correction does not count as the
  person's punch and does not shorten the time limit of a held "in".
- That limit is the first Asia/Manila midnight after the held "in", or
  60 minutes after the scheduled end of an overnight shift.
- A real punch in between still ends the rule, as before.
- Automatic closing of open time entries does not change.

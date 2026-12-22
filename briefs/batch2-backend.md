# Batch 2 brief: backend worker
You're the backend worker. Read CLAUDE.md, API_CONTRACT.md and SPRINT_BOARD.md.
Do tasks B3 then B6. Only touch files under `api/`.

For B3, implement the kiosk device and punch flow exactly as the contract says:
- Add persistent devices and time entries. A device has a name, creation time,
  last-seen time, revocation state, and a device token that is never returned
  or logged after pairing. A time entry records the user, server-side clock-in
  and clock-out times, and the device.
- Owners can create a single-use pairing code that expires after 10 minutes,
  list devices, and revoke a device. The tablet can pair without owner auth by
  sending the code and its name, and receives a device token.
- Kiosk calls use `X-Device-Token`, not the normal bearer token. Implement the
  active-staff name list, who-is-in list, and punch endpoint. Punch toggles
  between clock-in and clock-out, uses the server time, and accepts only an
  active staff member with the right PIN.
- Enforce the contract's errors and statuses: INVALID_PIN (401),
  TOO_MANY_ATTEMPTS (429 after 5 failed PIN attempts within 5 minutes per
  device), DEVICE_NOT_PAIRED (401), DEVICE_REVOKED (401), and STAFF_INACTIVE
  (403). Do not expose PINs, PIN hashes, or device tokens.
- Add focused tests for pairing-code expiry and single use, revoked and invalid
  devices, active-only kiosk staff, PIN lockout, punch in/out, and who-is-in.

For B6, outside the test environment, make startup fail clearly when
`JWT_SECRET` is missing, under 32 characters, or still the example placeholder.
Keep tests able to run with their test configuration. Do not print the secret.

Done means: the documented kiosk endpoints match API_CONTRACT.md, security
checks above work, existing and new API tests pass, and the server refuses an
unsafe JWT secret outside tests. Commit on this branch and give me a short
summary, plus anything you were unsure about.
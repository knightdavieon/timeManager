# timeManager product specification

## Purpose

timeManager helps a cafe manage staff schedules and record time worked. It has
three experiences:

- **Owner app** — manages staff, schedules, time records, and kiosk devices.
- **Staff app** — lets staff see their own schedule and hours, and change their
  password.
- **Shared kiosk** — a paired cafe tablet where active staff clock in and out
  with a name and PIN. Staff cannot clock in from their phones.

## Roles

### Owner

Owners can:

- create and manage staff accounts;
- set staff PINs, reset staff passwords, and deactivate staff;
- create, edit, delete, and filter shifts;
- review timesheets and time entries;
- create a tablet pairing code, view paired devices, and revoke a device.

An owner cannot deactivate themselves. Owners are not kiosk staff and do not
punch in or out through the kiosk.

### Staff

Staff can:

- sign in to their own account;
- see only their own shifts, hours, and clock status;
- change their own password;
- use a paired kiosk to clock in and out with their PIN.

Inactive staff cannot sign in, use a prior token, or use the kiosk. Their
historical records remain available to owners.

## Core rules

### Time and display

- The API stores time as ISO 8601 UTC.
- The app displays time in Asia/Manila.
- Online punches use server time. Punches saved offline use the tablet clock, and are
  marked if that clock looks wrong.
- A staff member can have only one open time entry at a time.

### Security and privacy

- Passwords are at least 8 characters.
- PINs are 4 to 6 digits.
- Passwords, password hashes, PINs, PIN hashes, and device tokens must never
  be returned or logged.
- Normal app calls use a bearer token. Kiosk calls use `X-Device-Token`.
- A kiosk device token is shown only when the tablet first pairs; afterward it
  is stored by the tablet and never shown in the UI.

### Kiosk safety

- An owner creates a single-use pairing code that expires in 10 minutes.
- A tablet pairs with the code and a device name.
- Owners can revoke a tablet at any time.
- The kiosk shows active staff only.
- Five failed PIN attempts within five minutes on one device cause a temporary
  lockout.

## Implemented product areas

### Authentication and accounts

- Login and role-based routing.
- Owner staff creation and listing.
- Staff profile access and password change.
- Owner staff editing, PIN setting, password reset, and deactivation.
- Rejection of inactive accounts at login, token-protected routes, and kiosk
  punch.

### Scheduling and time records

- Owner shift create, list, edit, delete, and filters.
- Owner timesheets with entries and total minutes.
- Staff clock status and personal time-entry history.
- Staff-only access to personal schedules and hours.

### Shared kiosk

- Device pairing, device listing, and revocation.
- Staff name picker, PIN pad, clock in/out result, and who-is-in list.
- Clear user-facing states for unpaired or revoked devices, wrong PINs,
  temporary lockout, and inactive staff.

## Current API reference

`API_CONTRACT.md` is the technical source of truth for routes, request bodies,
responses, roles, and existing error codes. This document explains product
behavior; it does not replace the contract.

## Built since the first version

Exact rules are in `API_CONTRACT.md`; releases are in `CHANGELOG.md`.

- **Account safety:** resetting a staff password ends that person's sessions. A staff
  member must be clocked out before they can be deactivated. Wrong password attempts
  are limited.
- **Time records:** forgotten clock-outs are closed automatically and marked. Dates are
  full Manila days, and overnight hours are split across the days they fall on.
- **Offline kiosk:** punches are saved on the tablet and sent later. Unclear ones wait
  for an owner on the punch issues page.
- **Requests from the tablet:** corrections and unpaid leave, approved by an owner.
- **Pay:** settings, holidays, daily rates, rest day pay, and a cutoff report for owners.
  The CSV export has hours only.
- **Alerts:** missed clock-out by Telegram, off until it is set up.
- **Screens:** bulk scheduling, logo, owner dashboard and printed timesheets.

## Approved, not built yet

- Contract and NDA signing on the staff member's own phone, required before clocking in
  once both documents are published (v1.3).

## Not in scope

See the backlog in `ROADMAP.md`.

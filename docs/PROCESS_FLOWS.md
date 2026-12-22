# timeManager process flows

This guide describes how people use timeManager. For exact API details, use
`API_CONTRACT.md`.

## 1. Owner prepares the cafe

1. Owner signs in to the owner app.
2. Owner adds each staff member with a name, email, and starting password.
3. Owner sets a 4–6 digit staff PIN for kiosk use.
4. Owner creates shifts for the upcoming week.
5. Owner creates a single-use tablet pairing code.
6. On the cafe tablet, a staff member or owner enters the code and gives the
   tablet a name.
7. The tablet is paired and ready for kiosk clocking.

**Result:** staff have accounts and schedules; the cafe has a known kiosk
rather than an untrusted tablet.

## 2. Staff clocks in at the kiosk

1. Staff opens the paired kiosk.
2. Staff chooses their name from the active-staff list.
3. Staff enters their PIN.
4. The kiosk sends the punch using its device token.
5. The server uses its own time and either clocks the person in or out.
6. The kiosk confirms the name, action, and Manila time.
7. The who-is-in list refreshes.

**Safety checks:** an unpaired or revoked tablet cannot punch; inactive staff
cannot punch; repeated failed PINs are temporarily locked out.

## 3. Owner checks who is working and hours worked

1. Owner opens the timesheet screen.
2. Owner chooses a date range and, if needed, one staff member.
3. The screen shows each person's time entries and total minutes.
4. Owner can also use the schedule view to compare planned shifts with the
   working day.

**Current behavior:** open entries are visible and need attention. The approved
automatic-midnight-close rule is pending future implementation.

## 4. Owner changes staff access

### Reset a staff password

1. Owner finds the staff member in the staff screen.
2. Owner chooses reset password and confirms the action.
3. Owner enters a new temporary password.
4. Staff signs in with the new password and can change it.

**Approved follow-up:** resetting a staff password will invalidate the staff
member's older sessions once that rule is implemented.

### Deactivate a staff member

1. Owner checks that the staff member is clocked out.
2. Owner selects deactivate and confirms the action.
3. The staff member is removed from kiosk choices and cannot sign in.
4. Past shifts and time-entry history remain in owner reports.

**Approved follow-up:** the system will explicitly block deactivation when the
staff member has an open entry.

## 5. Owner manages schedules

1. Owner opens the shift calendar.
2. Owner chooses a staff member, start time, end time, and optional note.
3. Owner saves the shift.
4. Owner can later edit or delete the shift.
5. Staff see only their own shifts.

For an overnight shift, the intended future behavior is to show it on the day
it starts with an overnight label, while reports split actual hours over the
affected days.

## 6. Kiosk pairing problems

### Tablet is not paired or was revoked

1. Kiosk tells the user that it needs pairing.
2. Owner creates a fresh pairing code in the owner app.
3. User returns to the kiosk pairing screen and enters the code and tablet
   name.

### Pairing code fails

The approved future experience is a clear, non-technical message explaining
whether the code is wrong, expired, or already used, followed by the next
step: ask the owner for a new code.

## 7. Staff views their own information

1. Staff signs in to the staff app.
2. Staff sees their own upcoming shifts.
3. Staff opens My Hours to see personal entries and current clock status.
4. Staff can change their password by entering the current password and a new
   password.

Staff cannot see another person's schedule, entries, timesheet, or device
controls.

## 8. Exception handling and future owner review

A missed clock-out can make a time record inaccurate. The approved direction
is:

1. Automatically close an entry at midnight Manila time.
2. Mark it as automatically closed for the owner.
3. Let the owner review it.
4. Add an owner correction flow in a later batch so the true time can be
   recorded with accountability.

Until that future work is shipped, owners should ensure staff clock out before
leaving and before a staff account is deactivated.

# timeManager features

Written by the PO for v1.3, 2026-12-27. This says what each feature must do. Exact routes, data
and calculation rules are in `API_CONTRACT.md`.

- **Built** means it is in a tagged release.
- **Approved** means the owner agreed to it, and it is not built yet.
- **Not approved** means it is only an idea. Do not build it.

The owner approved the "must" priorities on 2026-12-27. All people in the examples are made up. All
times are Manila time.

## 1. Already built (up to v1.2.1)

| Area | What people can do |
|---|---|
| Accounts | Owners and staff log in. Owners add, edit and deactivate staff, set PINs and reset passwords. Wrong password attempts are limited. |
| Kiosk | Staff clock in and out with name and PIN on the paired cafe tablet only. It shows who is in. |
| Offline kiosk | The tablet saves punches without internet and sends them later. Unclear ones wait on Punch issues. |
| Schedule | Owners add, edit and delete shifts, one by one or in bulk. Staff see their own. |
| Time records | Timesheet, late marks, automatic closing of forgotten clock-outs, no overlapping hours. |
| Requests | Staff ask for corrections and unpaid leave on the tablet. Owners approve or reject. |
| Pay (owners only) | Daily rates, holidays, pay settings, cutoff report, offset, rest day pay, hours-only CSV. |
| Alerts | Missed clock-out by Telegram, off until it is set up. |
| Screens | Cafe design, grouped menu, owner dashboard, logo, printed timesheets with or without money. |

Not confirmed yet: the offline test on the real tablet, and whether the live app already runs v1.2.1.

**Signing is not built.** No code for it exists in `api/` or `web/`, or on the worker branches.

## 2. v1.3: contract and NDA signing (approved, not built)

**Why:** the cafe needs every staff member's signed Employment Agreement and Non-Disclosure
Agreement on record, without chasing paper.

**In short:** the owner publishes both documents. Staff read and sign them on their own phones.
Once both are published, a staff member who has not signed cannot clock in.

The owner's decisions of 2026-12-27 are included below and listed in section 3. The owner also
approved the wording for them in `API_CONTRACT.md`, section "Documents and signing: decisions (v1.3)".

### SIGN-1 Owner prepares and publishes the documents
For: owners. Priority: must. Board: B24, F30.

1. Before anything is published, the owner sees two documents, "Employment Agreement" and
   "Non-Disclosure Agreement", with the approved starting text and marked as not published.
2. The text still says "[Café legal name]" and the owner taps publish: it is refused, the screen
   shows which brackets are not filled in, and staff see no change.
3. The owner fills in every bracket and publishes: the document becomes version 1 with today's
   date. The next publish makes version 2.
4. Before publishing, the owner is warned in plain words that once both documents are published,
   staff who have not signed cannot clock in.
5. Only the NDA is published: Ana can already sign it, and nobody is stopped from clocking in.
6. Text such as `<b>Pay</b>` shows exactly as typed. It never becomes bold or runs as code.
7. The connection drops while publishing: the owner sees an error and their typed text is still
   on the screen.
8. A staff member cannot open, change or publish the owner's documents page.
9. The owner types `{{salary}}`, a fill-in the app does not know, and taps publish: it is refused,
   the screen shows `{{salary}}` as the problem, and staff see no change.
10. The Employment Agreement's type line fills in each person's own employment type. The owner does
    not choose one type for everyone.
11. The NDA starting text says it lasts 2 years after employment ends. The owner can change the
    number before publishing.

Out of scope: more than two documents, uploading Word or PDF files, bold text or pictures, and
taking back a published document.

### SIGN-2 Owner sets each person's job details
For: owners. Priority: must. Board: B24, F30.

1. The owner sets Ana's position to "Barista", her start date to January 16, 2027 and her employment
   type to "regular". After reloading the page, all three are still there. The types are
   probationary, regular and part-time.
2. A person with nothing set shows empty details, not an error or a made-up value.
3. Ana's Employment Agreement shows "Barista", "regular", her start date and her daily rate. Ben's
   shows "part-time", from the same published text.
4. The name inside both documents is the account name. Ana's account says "Ana", so the text says
   "Ana". The full name she types when signing appears with her signature.
5. A rate of ₱650 shows as pesos (650.00), never as 65000.
6. The rate shown is the one for the signing day, or for the start date if that is later:
   - Dina signs on January 10 and starts on January 16. Her ₱600 rate also starts on January 16.
     Her agreement says 600.00.
   - Ana already works here and signs on January 10. She gets ₱650 now, and ₱700 from February 1 is
     already saved. Her agreement says 650.00.
7. The owner later changes Ana's position to "Senior Barista": the copy she already signed still
   says "Barista".
8. A staff member cannot see or change anyone's job details through the owner's pages.

Out of scope: job history, other employment types, and different pay rules for each type. Setting
the daily rate here; that stays in Pay settings.

### SIGN-3 Staff read and sign on their own phone
For: staff. Priority: must. Board: B24, F29.

1. Ana logs in on her phone with a document to sign: she lands on it. My shifts and My hours still
   open from the menu.
2. She can read the full text on a phone screen without sideways scrolling.
3. To sign, she types her full name and address, ticks "I agree", draws her signature with a finger
   and confirms. If any one of these is missing, nothing is sent and the screen says what is missing.
4. She can clear the signature and draw it again before confirming.
5. After confirming, the document shows as signed with the Manila date and time. She signs the
   other document the same way.
6. The signal drops when she taps confirm: she is told it was not confirmed. When she tries again,
   it is either signed now or shown as already signed. There is never a second record.
7. The owner publishes a new version while Ana is reading: her signature is not saved, she is told
   the text changed, and she sees the new text.
8. Ana reads "650.00". Before she confirms, the owner changes her rate to ₱600: her signature is not
   saved, she is told the text changed, and she must read and sign the new text. The same happens if
   any other filled-in detail changes.
9. Dina's start date is not set. Her Employment Agreement opens and shows "not set yet" where the
   date belongs. She cannot sign it, and is told to ask the owner to complete her details.
10. The NDA uses only Dina's name, so she can sign it now.
11. A signature that is not a real PNG image, or is over 200 KB, is refused with a plain message.
    Nothing is saved.
12. Ana can never see or sign Ben's documents.
13. After signing, Ana can open her exact signed copy: the text as she signed it, the full name and
    address she typed, her signature, and the Manila date and time.
14. Ana signed at ₱650. Her rate is now ₱700, and version 2 is published without asking her to sign
    again: her signed copy still says 650.00 and version 1.
15. The "I agree" tick is required on the screen but is not saved separately in the signed record.
16. An owner who logs in is never asked to sign. Owners do not clock in.

Out of scope: signing on the cafe tablet, signing for someone else, email copies, photos of IDs.

### SIGN-4 No clock-in until both documents are signed
For: owners and staff. Priority: must. Board: B24, F30.

1. Both documents are published and Ben has signed neither. He enters his correct PIN to clock in:
   he is not clocked in, and the tablet says in plain words to sign on his own phone first.
2. Ben signs only the contract: he still cannot clock in. He signs the NDA too: his next try works,
   with no action by the owner.
3. Ana clocked in at 8:00 AM. The owner publishes both documents at 10:00 AM. Ana can clock out at
   12:00 noon without signing. At 1:00 PM she must sign before clocking in again.
4. Ben is refused at 8:00 AM, signs, and clocks in at 8:20 AM: his record starts at 8:20 AM and
   shows 20 minutes late, as today. The refused try creates no hours.
5. Someone who enters a wrong PIN still sees the wrong PIN message, as today.
6. Until both documents are published, clocking in works exactly as in v1.2.1.
7. Ben has not signed, and his offline 8:00 AM clock-in is waiting for review. The internet returns,
   and at 5:00 PM he enters his correct PIN to go home: the 5:00 PM punch is saved on Punch issues
   with the 8:00 AM one, as a clock-out with the reason that he had not signed. The tablet says:
   "Saved for an owner to review. You are not clocked in." Neither punch counts until an owner
   approves it.
8. The same day, but Ben signs at 8:30 AM and no owner has reviewed the 8:00 AM punch yet: his
   5:00 PM punch is still saved for review as in 7. He is not clocked in at 5:00 PM.
9. Ben's Monday 8:00 AM clock-in is still waiting for review and he forgot to clock out. On Tuesday
   at 8:00 AM he enters his correct PIN: this is a new clock-in, not Monday's clock-out. If he still
   has not signed, he is told to sign first. If he has signed, he is clocked in at 8:00 AM.
10. The rule in 7, 8, 12 and 13 ends when the app would close a forgotten clock-out: at midnight, or
    60 minutes after an overnight shift ends. Ben's shift is 10:00 PM to 6:00 AM and his 10:00 PM
    clock-in is waiting for review: his punch at 6:10 AM is saved for review as going home. A punch
    at 7:30 AM is a new clock-in.
11. Only the one punch after a waiting clock-in is saved for review. If it is saved as a clock-out,
    later punches follow the normal rules. If it is itself a clock-in, see 12.
    Ben's offline 8:00 AM clock-in is waiting for review, and the internet is back:
    - At 12:00 noon he enters his correct PIN to go to lunch: this punch is saved for review as a
      clock-out, as in 7.
    - At 1:00 PM he comes back and has signed both documents: he is clocked in at 1:00 PM as normal,
      even if no owner has reviewed the morning yet. At 5:00 PM he clocks out as normal.
    - If he still has not signed at 1:00 PM, he is not clocked in and is told to sign first.
    - He signed at lunch, and the owner later approves the morning: the timesheet shows 8:00 AM to
      12:00 noon and 1:00 PM to 5:00 PM, 8 hours. Until then, only the afternoon's 4 hours count.
12. A saved clock-in that waits only because it follows a waiting clock-in also counts as a waiting
    clock-in, so the punch after it is saved for review too. Ben's offline 8:00 AM clock-in is
    waiting for review. He signs both documents at 8:30 AM and forgets to clock out for lunch:
    - At 1:00 PM the tablet is offline and he answers "In": this clock-in is saved for review, even
      though he has signed.
    - At 5:00 PM the internet is back and he enters his correct PIN to go home: this punch is saved
      for review as a clock-out, with the message in 7. He is not clocked in by mistake.
    - The 5:00 PM punch is a clock-out, so his next punch follows the normal rules.
13. A punch with no In or Out answer, from someone who had not signed at that time, counts like a
    waiting clock-in. The tablet is offline at 8:00 AM. Ben, who has not signed, enters his correct
    PIN and leaves without answering In or Out:
    - The 8:00 AM punch waits on Punch issues with no answer, as today. The owner chooses in or out
      when approving it.
    - At 5:00 PM the internet is back, the 8:00 AM punch is still waiting, and he enters his correct
      PIN to go home: this punch is saved for review as a clock-out, with the message in 7. This is
      the same if he signed during the day.
    - If Ben had already signed before 8:00 AM, this rule does not apply: his 5:00 PM punch follows
      the normal rules.

Out of scope: a waiting period, exceptions for one person, blocking schedules, hours or requests.

### SIGN-5 Offline clock-ins by someone who has not signed
For: owners and staff. Priority: must. Board: B24, F30.

1. The tablet is offline. Ben, who has not signed, clocks in at 8:00 AM: the tablet saves it. After
   it reconnects, the punch is on Punch issues, with a plain reason that he had not signed.
2. That punch does not count in Ben's hours until an owner approves it. That day's pay shows as
   pending, not ₱0.
3. Ben's offline clock-out at 5:00 PM the same day is not lost either. If it cannot be matched yet,
   it also waits on Punch issues.
4. The owner approves the 8:00 AM clock-in, then the 5:00 PM clock-out: the timesheet shows 8:00 AM
   to 5:00 PM, 9 hours. This works even if Ben still has not signed.
5. Owner approval also works for an unsigned person's punch held for another reason, such as a wrong
   PIN, and for their correction requests. Existing checks, such as no overlapping hours, still apply.
   Ben still cannot make a new clock-in until he signs.
6. The owner rejects the punch: it adds no hours, and the record of it is kept.
7. Ana was clocked in before she had to sign, and clocks out offline: it counts as normal.
8. The same saved punch is sent twice because of a bad connection: it appears once.
9. What counts is whether the person had signed at the time of the punch, not when it is sent:
   - Ben clocks in offline at 8:00 AM, signs at 8:30, and the tablet reconnects at 9:00: his punch
     waits for an owner.
   - Ana had signed and clocks in offline at 8:00 AM. At 8:30 a new version is published that she
     must sign. The tablet reconnects at 9:00: her punch counts as normal.
   - The exception is a punch that follows one still waiting for review. It can be saved for review
     even if the person has signed since. See SIGN-4, items 7 to 13.

Out of scope: showing on the offline tablet who has signed.

### SIGN-6 New versions and signing again
For: owners and staff. Priority: must. Board: B24, F29, F30.

1. Ana signed version 1. The owner publishes version 2 without ticking "ask staff to sign again":
   Ana still counts as signed and can clock in.
2. Ben never signed. He is shown version 2, and that is the version he signs.
3. The owner publishes version 3 with the tick: Ana and Ben must sign version 3 before their next
   clock-in. If they are clocked in at that moment, they can still clock out.
4. Ana's version 1 record stays exactly as she signed it, next to her version 3 record.
5. The owner publishes version 2 of the NDA only, with the tick: Ana signs only the NDA again.
6. Ana's daily rate, position, start date or employment type changes after she signed: she is not
   asked to sign again.

Out of scope: showing what changed between versions, asking only some people to sign again.

### SIGN-7 Owner sees, opens and prints signed copies
For: owners. Priority: must. Board: B24, F30.

1. For each published document, the owner sees every active staff member as "signed" or "needs to
   sign". Signed ones show the version, date and time. Ben, who never signed, shows "needs to sign".
2. Ana signed version 1. Version 2 is published without the "sign again" tick: she still shows
   "signed", version 1. Version 3 is published with the tick: she shows "needs to sign".
3. The owner opens Ana's signed copy: it shows the title, version, the exact text she signed, the
   full name and address she typed, her signature, and the Manila date and time.
4. The owner prints it or saves it as a PDF: the paper shows the same, without menus or buttons,
   plus a blank line where the cafe can sign by hand.
5. Nobody can change or delete a signed record in the app, including owners.
6. Ana is deactivated: the owner can still open and print her signed copies.
7. The list cannot load: the owner sees an error and a way to try again, not "nobody has signed".
8. A staff member cannot open the owner's list or another person's signed copy.

Out of scope: a drawn cafe signature in the app, sending copies by email, printing everyone at once.

### SIGN-8 The update is safe for the live app
For: owners. Priority: must. Board: B24.

1. On a test copy with existing data, every staff member, shift, punch, request and rate is the
   same after the update as before.
2. Right after the update nothing is published, so everyone clocks in as usual.
3. A tablet that still shows the previous version can send its saved punches, and none are lost.
4. If the release is rolled back, v1.2.1 runs on the updated database and the signed records are
   still in it. While rolled back, nobody is stopped from clocking in.
5. The rollback steps are written down in `CHANGELOG.md`.
6. Signatures, addresses and PINs never appear in the server's logs.

Out of scope: updating the live server. The owner does that.

### Moved to the next release: database backup button
For: owners. Priority: later. Not part of v1.3. The owner agreed to it (owners only, password asked
again), but moved it on 2026-12-27. Its criteria will be written when that release starts. Until
then, the daily backup in the server guide is the way to save the data.

## 3. Owner decisions

All on **2026-12-27**. The owner chose the recommended option for questions 1 to 17, then chose
option A for the lunch break case (18). After the first QA round, the owner approved 19 and 20, which
add to 3, 16 and 18. The owner also approved:

- the "must" priority for SIGN-1 to SIGN-8;
- the wording in `API_CONTRACT.md`, section "Documents and signing: decisions (v1.3)".

| No. | Decision | Where |
|---|---|---|
| 1 | For an offline clock-in, the time of the punch decides if the person had signed. | SIGN-5 |
| 2 | Each person has an employment type, and the agreement fills it in. | SIGN-1, SIGN-2 |
| 3 | If a clock-in is waiting for review, the punch to go home is saved for review too. | SIGN-4 |
| 4 | Owner approval always works, even if the person has not signed. | SIGN-5 |
| 5 | A missing detail stops only the document that uses it. | SIGN-3 |
| 6 | The rate shown is for the signing day, or for the start date if later. | SIGN-2 |
| 7 | If a detail changes while someone is reading, they must read and sign the new text. | SIGN-3 |
| 8 | Staff can open their exact signed copy. | SIGN-3 |
| 9 | The owner sees "signed" or "needs to sign" for each person and document. | SIGN-7 |
| 10 | The database backup button moves to the next release. | End of section 2 |
| 11 | The text uses the account name. The typed name and address go with the signature. | SIGN-2, SIGN-7 |
| 12 | The printed copy has a blank line for the cafe's signature. | SIGN-7 |
| 13 | Publishing with an unknown fill-in is refused. | SIGN-1 |
| 14 | The "I agree" tick is required but not saved separately. | SIGN-3 |
| 15 | The NDA lasts 2 years after employment ends. | SIGN-1 |
| 16 | If he signs during the day while his clock-in is waiting for review, the punch to go home is still saved for review. | SIGN-4 |
| 17 | The next punch counts as going home only until the app would close a forgotten clock-out. After that it is a new clock-in. | SIGN-4 |
| 18 | Lunch break: only the one punch after the waiting clock-in is saved for review. Later punches follow the normal rules. Decision 19 covers a second saved clock-in. | SIGN-4 |
| 19 | A saved clock-in that waits only because it follows a waiting clock-in also counts as a waiting clock-in. The punch after it is saved for review too. | SIGN-4 |
| 20 | A punch with no In or Out answer, from someone who had not signed at that time, counts like a waiting clock-in. The next punch is saved for review too. | SIGN-4 |

## 4. Before the owner publishes

The app will refuse to publish until these blanks are filled in. Nobody else should guess them.

- Both documents: the cafe's legal name.
- Employment Agreement: cafe address, owner's name, length of probation (not more than 6 months),
  standards for becoming regular, pay days, and dress, grooming and phone rules.

Each person also needs these before they can sign the Employment Agreement: position, start date,
employment type and daily rate.

Both drafts are still marked "DRAFT for review, not legal advice". The owner may want a lawyer to
read them first.

## 5. Ideas, not approved

- Signing other documents, such as work procedures. The owner is checking with the co-owner first.
- Pausing the clock-in rule if documents were published by mistake.
- A list of staff with missing job details, shown before publishing.
- A reminder to staff who have not signed.

Older ideas are in the backlog in `ROADMAP.md`.

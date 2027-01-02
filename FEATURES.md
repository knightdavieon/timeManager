# timeManager features

Written by the PO for v1.3 on 2026-12-27, updated for v1.4 on 2026-12-28 and for v1.5 on
2027-01-02. This says what each feature must do. Exact routes, data and calculation rules are in `API_CONTRACT.md`.

- **Built** means it is in a tagged release.
- **Built and merged, not live** means the code is in `main`, but the cafe does not use it yet.
- **Approved** means the owner agreed to it, and it is not built yet.
- **Not approved** means it is only an idea. Do not build it.

| Section | What it holds | State |
|---|---|---|
| 1 | Up to v1.2.1 | Built |
| 2 to 4 | v1.3 signing, owner decisions, before publishing | Built, live since 2026-12-28 |
| 5 | Ideas | Not approved |
| 6 | v1.4: the punch after an unanswered one, and a safe update | Built, live since 2026-12-28 |
| 7 | What was needed from the owner before v1.4 | Past, see section 12 for now |
| 8 | Contract wording for v1.4 | Approved, in the contract |
| **9** | **v1.5: locks, co-owners, employee links, two fixes** | **Approved on 2027-01-02, not built** |
| 10 | Open questions for v1.5 | None open |
| **11** | **Contract mismatches and needed changes for v1.5** | **Exact wording still to be approved** |
| **12** | **What is still needed from the owner** | **Waiting for the owner** |

This table is the current state. Sections 2, 6, 7 and 8 keep the words they had before v1.4 went live, such as "not live"
and "not built".

The owner approved the "must" priorities for v1.3 and v1.4 on 2026-12-27, and for v1.5 on 2027-01-02. All people in the examples are made
up. All times are Manila time.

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

Not tested: sending saved offline punches from the real tablet after an update. The owner accepts this for the v1.5 live update
(decision 55, SAFE-2 item 3).

## 2. v1.3: contract and NDA signing (built and merged, not live)

**State on 2026-12-28:** SIGN-1 to SIGN-8 are built and in `main`. QA passed them. In
`v1.3-acceptance.md`, 71 of 77 criteria are accepted, none is rejected, and 6 need the owner to try
them: SIGN-3 items 1 to 4, SIGN-7 item 4 and SIGN-8 item 3. I have no record of those tries yet.

**Do not update the live app from the tag `v1.3.0`.** The tag was made before the signing code was
merged, so it has no signing in it. The app code in `main` is the code QA tested.

**The plan (decision 27):**
1. The owner does the 6 tries (tests A, B and C in `v1.3-acceptance.md`).
2. If they all pass, `main` is tagged `v1.3.1`. The old tag `v1.3.0` stays where it is.
3. The owner puts `v1.3.1` live. v1.4 follows later.

If a try fails, there is no tag until it is fixed and checked again. v1.4 code must not be merged into
`main` before the `v1.3.1` tag is made, or the tag would hold untested work. `CHANGELOG.md` still lists
signing under 1.3.0; the PM should list it under 1.3.1.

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

    v1.4 adds one case: an unanswered punch that follows a waiting clock-in. See PUNCH-1.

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

### Cancelled: database backup button
Not part of v1.3, v1.4 or any later release. The owner moved it out of v1.3, then cancelled it on
2026-12-27 (decision 28). The app gets no backup download. The daily backup in the server guide,
`docs/PRODUCTION_UBUNTU24.md`, stays the way to save the data. `ROADMAP.md` still lists the button for
the next release; the PM should mark it cancelled there.

## 3. Owner decisions

Decisions 31 to 55, for v1.5, are in section 9. Those below are all on **2026-12-27**. The owner chose the recommended option for questions 1 to 17, then chose
option A for the lunch break case (18). After the first QA round, the owner approved 19 and 20, which
add to 3, 16 and 18. Decision 21 came with the v1.3 acceptance and is for v1.4. For 22 to 27, the owner
chose the recommended option A for all six v1.4 questions. Decision 28 then cancelled the backup button,
and with it decisions 10 and 22 to 24. They stay in the list as a record only. Decisions 29 and
30 approve the v1.4 wording and the last rare case. The owner also approved:

- the "must" priority for SIGN-1 to SIGN-8, and for PUNCH-1 and SAFE-1;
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
| 10 | **Cancelled by 28.** The database backup button moves to the next release. | End of section 2 |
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
| 21 | v1.4: a punch with no In or Out answer that follows a waiting clock-in also makes the next punch saved for review, even if the person has signed since. | PUNCH-1 |
| 22 | **Cancelled by 28.** How the backup file is locked with a separate password. | None |
| 23 | **Cancelled by 28.** No restore button; written restore steps instead. | None |
| 24 | **Cancelled by 28.** Limits for wrong passwords on the backup button. | None |
| 25 | v1.4: if several punches in a row have no answer, each one passes the rule on to the next punch, until an answered clock-out or the end of the day. | PUNCH-1 |
| 26 | v1.4: if the owner rejects the waiting clock-in but the unanswered punch after it is still waiting, the next punch is still saved for review. | PUNCH-1 |
| 27 | v1.3 goes live first. After the owner's 6 tries pass, `main` is tagged `v1.3.1` and that goes live. The tag `v1.3.0` is left alone. v1.4 follows. | Section 2, SAFE-1 |
| 28 | The manual database backup button is cancelled. A download button in the app makes it more vulnerable. v1.4 is only the unanswered-punch fix and the safe update. | End of section 2, section 6 |
| 29 | The v1.4 contract wording is approved exactly as written in section 8. | Section 8 |
| 30 | v1.4: if the owner rejects the unanswered punch first and leaves the clock-in waiting, the normal rules apply to the next punch, as in v1.3. | PUNCH-1 |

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
- Automatic backups to a cloud drive.
- Saving the punch after **any** unanswered one for review, for everyone. Today, if Ana answers nothing
  at 1:00 PM, her 5:00 PM punch clocks her in. PUNCH-1 fixes this only after a waiting clock-in.

Added with v1.5, none of them asked for by the owner:
- A second login step for owners, such as a code from an app.
- Signing out all other devices when someone changes their own password.
- A Telegram alert when a login is locked everywhere, or when an application is waiting.
- Handing over the main role in the app. For now it is a server command (decision 38).
- Filling in the signing address from the address in the employee form.
- A warning when a new application has the same phone number as an existing person.
- Co-owners who cannot see pay.

Older ideas are in the backlog in `ROADMAP.md`.

## 6. v1.4 (approved, not built)

v1.4 is only PUNCH-1 and SAFE-1. PUNCH-1 is the one change the owner approved. SAFE-1 is the usual release
rule from `ROADMAP.md`, not a new feature. The owner approved the "must" priority for both on 2026-12-27.
Decisions 21, 25, 26, 27, 29 and 30 are included below. The backup button is cancelled (decision 28). Work
cannot start until the approved wording in section 8 is merged.

### PUNCH-1 The punch after an unanswered one is saved for review
For: owners and staff. Priority: must. Adds to SIGN-4, items 11 to 13.

**Why:** in v1.3, Ben can be clocked **in** by mistake when he goes home.

"Waiting clock-in" means the same as in SIGN-4: a clock-in saved because the person had not signed, or
one that counts like it under items 12 and 13.

The day used below: Ben earns ₱650 and his shift is 8:00 AM to 5:00 PM. His offline 8:00 AM clock-in is
waiting for review. He signs both documents at 8:30 AM. At 1:00 PM the tablet is offline; he enters his
correct PIN but answers neither In nor Out.

1. At 5:00 PM the internet is back and he enters his correct PIN: the punch is saved for review as a
   clock-out. The tablet says: "Saved for an owner to review. You are not clocked in."
2. Punch issues then shows all three punches: 8:00 AM, 1:00 PM with no answer, and 5:00 PM as a
   clock-out. The day's pay is pending, not ₱0.
3. The reason shown for the 5:00 PM punch is true. It does not say that Ben had not signed at 1:00 PM.
   Today's text would: "Their punch before this one was held because they had not signed their documents."
4. The owner approves 8:00 AM, then 5:00 PM, and rejects 1:00 PM: the timesheet shows 8:00 AM to 5:00 PM,
   9 hours, and the day pays ₱650.
5. Only the one punch is saved this way. After the 5:00 PM clock-out, his next punch follows the normal
   rules: on Tuesday at 8:00 AM he is clocked in.
6. The tablet is still offline at 5:00 PM and he answers "Out": after it reconnects, that punch waits on
   Punch issues too. The same punch sent twice appears once.
7. The rule ends when the app would close a forgotten clock-out, as in SIGN-4 item 10:
   - He makes no 5:00 PM punch. His punch on Tuesday at 8:00 AM is a new clock-in.
   - His shift is 10:00 PM to 6:00 AM, his 10:00 PM clock-in is waiting, he signs at 10:30 PM, and his
     2:00 AM punch has no answer: a punch at 6:10 AM is saved for review, and one at 7:30 AM is a new
     clock-in.
8. The owner approves the 8:00 AM clock-in at 3:00 PM: Ben is now really clocked in, so his 5:00 PM punch
   clocks him out as normal.
9. The owner answers "Out" for the 1:00 PM punch before 5:00 PM, and the app says it does not fit yet:
   the answer is kept, and Ben's next punch follows the normal rules, as in v1.3.
10. The 1:00 PM punch had a wrong PIN: it does not count as Ben's punch. His 5:00 PM punch is still saved
    for review, because it is the first one after the waiting 8:00 AM clock-in.
11. Known cost, the same as in v1.3 item 13. Ben's unanswered punch was at 12:00 noon, going to lunch. At
    1:00 PM he comes back and enters his PIN: it is saved for review and he is told he is not clocked in.
    He enters it again at 1:01 PM and is clocked in at 1:01 PM.
12. Nothing changes for Ana, who had signed and has no waiting clock-in: after an unanswered punch, her
    next punch follows the normal rules, as today.
13. Several punches in a row with no answer: each one passes the rule on to the next.
    - Ben answers nothing at 12:00 noon and nothing at 1:00 PM. His 5:00 PM punch is saved for review as a
      clock-out, with the message in 1. All four punches are on Punch issues.
    - After that clock-out, his next punch follows the normal rules, as in 5.
    - The end time in 7 does not move. On the 10:00 PM to 6:00 AM shift he also answers nothing at
      6:30 AM: a punch at 7:30 AM is still a new clock-in.
14. The owner rejects the 8:00 AM clock-in at 3:00 PM but leaves the unanswered 1:00 PM punch waiting:
    - Ben's 5:00 PM punch is still saved for review as a clock-out, with the message in 1.
    - If he was in fact starting work at 5:00 PM, he is told he is not clocked in. He enters his PIN again at
      5:01 PM and is clocked in at 5:01 PM.
    - If the owner had rejected the 8:00 AM clock-in before 1:00 PM, nothing was waiting at 1:00 PM, so the
      normal rules apply.
15. The opposite order, a rare case: the owner rejects the unanswered 1:00 PM punch at 3:00 PM but leaves the
    8:00 AM clock-in waiting. The normal rules apply, as in v1.3:
    - Ben's 5:00 PM punch to go home clocks him **in** by mistake, and the owner fixes his ₱650 day by hand.
    - Deciding the 8:00 AM punch first avoids this.

Out of scope: clock-ins waiting for other reasons, such as a wrong PIN; an unanswered punch that follows a
waiting clock-**out**; changing how the tablet asks In or Out.

### SAFE-1 The update is safe for the live app
For: owners. Priority: must.

1. On a test copy of v1.3.1 with existing data, every staff member, shift, punch, request, rate and signed
   document is the same after the update to v1.4 as before.
2. A tablet that still shows v1.3.1 can send its saved punches, and none are lost.
3. After going back to v1.3.1, the app runs on the same database. Punches saved by PUNCH-1
   are still on Punch issues and the owner can decide them.
4. The rollback steps are written in `CHANGELOG.md`.

Out of scope: updating the live server, which the owner does, and updating straight from v1.2.1 to v1.4.

## 7. What is still needed from the owner

No v1.4 questions are open. The wording, the priorities and the last rare case were approved on 2026-12-27.

**To do, before v1.4 work starts**
- Merge the PR that adds the section 8 wording to `API_CONTRACT.md`.

**To do or confirm, before v1.3.1 goes live**
- The 6 tries: tests A, B and C in `v1.3-acceptance.md`.
- Which version the live app runs now. QA tested the update and the way back only from v1.2.1.

## 8. Contract wording for v1.4

**Approved by the owner on 2026-12-27, exactly as written below** (decision 29). It is not in the project yet:
the chief adds this exact text through a PR, and the owner merges it.

### `API_CONTRACT.md`: paste at the end of the file

No existing line is changed or removed. `CLAUDE.md` and `docs/SPECIFICATION.md` need no change for v1.4.

```markdown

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
```

## 9. v1.5 (approved, not built)

From the owner's request of 2027-01-02 (`v1.5-request.md`). On the same day the owner accepted the recommended option
for all 12 questions and my readings of the request, and marked every v1.5 feature as must. No code starts before the
contract wording is approved and merged (section 11).

People in the examples: **Liza** is the main owner, **Marco** is a co-owner, **Ana** and **Ben** are staff,
**Dina** is a new employee.

### Owner decisions for v1.5 (all on 2027-01-02)

| No. | Decision | Where |
|---|---|---|
| 31 | Owners see locked tablets and locked logins and can unlock them. Each unlock is recorded. Passwords and PINs do not change. | LOCK-1 |
| 32 | A co-owner is added from the owner view. The adding owner enters their own password. No access until the co-owner accepts. It can be cancelled before that. Decision 40 says who may add. | OWN-2 |
| 33 | Only the main owner, the first owner account, can remove or restore a co-owner, with their password and by typing the co-owner's email. Nobody can remove the main owner. | OWN-1, OWN-3 |
| 34 | New employees join by a link the owner sends. It works once, for 3 days, and can be cancelled. Nothing is active until an owner approves. | HIRE-1 to HIRE-3 |
| 35 | Correct the untrue line on the tablet (v1.4 question 1). | FIX-1 |
| 36 | Hold the going-home punch even after an approved correction (v1.4 question 2, option B). | FIX-2 |
| 37 | The main owner is the oldest owner account. In the live app that is the owner's own account, the first one made by the setup command. The update shows its name and email and waits for a yes. Decision 52 says what counts as the yes. | OWN-1 |
| 38 | If the main owner is locked out for good, only server commands help: one resets the password and unlocks the login, another names a different owner as main. | OWN-1 |
| 39 | A co-owner link also needs a 6-digit code, told by phone. Five wrong tries cancel the invitation. | OWN-2 |
| 40 | Only the main owner adds co-owners and cancels their invitations. | OWN-2 |
| 41 | An email that already has a staff account is refused for a co-owner. They use another email and keep the staff account. | OWN-2 |
| 42 | No limit on how often owners can unlock during an attack, but a clear warning. | LOCK-1 |
| 43 | Today's "Add staff" button stays, for someone who cannot use a link. | HIRE-3 |
| 44 | Owners see and change personal details, also for current staff. Each person sees their own and asks an owner to correct them. | DATA-1 |
| 45 | When an application is rejected, the person's details, password and PIN are erased after a warning. | HIRE-3 |
| 46 | When someone leaves, nothing is erased by itself in v1.5. The owner asks a lawyer or accountant, then decides for a later release. | DATA-1 |
| 47 | The form shows the recommended privacy text. | HIRE-2 |
| 48 | A restored co-owner logs in with their old password. | OWN-3 |
| 49 | My readings of the request are right: any owner can unlock, invite employees, cancel employee links, and approve or reject; co-owner invitations are links too, for 3 days; an emergency contact is a name and a phone number; all fields are required; approval has no time limit; the rate counts from the start date; employee links can have a label. | All |
| 50 | Every v1.5 feature is a must. | All |
| 51 | **Replaced by 55.** The offline test on the real tablet after v1.4 is still not done. It must be done before the v1.5 live update. Decision 53 says how. | SAFE-2, section 12 |
| 52 | The shown name and email, plus the STOP step in the server guide, count as the yes. The app itself does not ask. | OWN-1 item 2 |
| 53 | **Replaced by 55.** One offline test on the real tablet, on a practice copy updated from v1.4.0 to v1.5, never the live app. It also closes the old v1.4 tablet test (SAFE-1 item 2). | SAFE-2 item 3, section 12 |
| 54 | The rollback steps are in the server guide. `CHANGELOG.md` points there. | SAFE-2 item 6 |
| 55 | Later than 53: no practice copy and no tablet test before the v1.5 live update. The owner accepts that it is untested on the real tablet. Instead, every punch must be sent (Unsynced punches: 0), the cafe closed, and a backup made first. SAFE-1 item 2 stays not tested. | SAFE-2 item 3, section 12 |

### LOCK-1 See and unlock locked tablets and logins
For: owners. Priority: must.

**Why:** today a locked tablet or login can only be waited out, and no owner can see that it happened.

1. Someone enters 5 wrong PINs on the "Counter" tablet from 9:00 to 9:02 AM. At 9:03 the owner view shows
   "Counter" as locked until 9:05 AM.
2. The screen says this stops **everyone** on that tablet, for clocking in and out, not only one person.
3. Liza, or any other owner, taps Unlock at 9:03: Ana can clock in on that tablet at once with her own PIN, without reloading it.
4. Ana enters 5 wrong passwords on her phone from 9:00 to 9:04 AM. The list shows Ana, her email, and "locked
   for one place until 9:15 AM". After Unlock she can log in with her right password at once.
5. After 20 wrong passwords in an hour, from any mix of places, the list says "locked everywhere" and until
   when. Unlock clears both kinds of lock for that login.
6. Unlock changes no password or PIN. Ana's old password still works, and a wrong one is still refused.
7. Unlock lifts the lock, not the limit: 5 more wrong PINs lock the tablet again.
8. Each unlock is recorded: who unlocked, which tablet or login, and the Manila date and time. Owners can see
   the list. Nobody can change or remove a record in the app.
9. Liza and Marco tap Unlock on the same lock at the same moment: both see that it is unlocked, and no error.
   The lock ended by itself before the tap: the screen says so, and no unlock is recorded.
10. Wrong passwords for an email that has no account are not listed. An address typed by a stranger never
    shows up on the owner's screen. Revoked tablets and inactive accounts are not listed either.
11. Ana, as staff, cannot see the list or unlock anything, even by sending the request without the screen.
12. The list cannot load: the owner sees an error and "Try again", not "nothing is locked".
13. Under attack: a stranger keeps guessing Ana's password and has locked her login everywhere.
    - The list shows the number of wrong tries and warns that it may be an attack, and that it can lock again
      within seconds.
    - Liza unlocks: the stranger gets at most 20 more wrong tries before it locks again.
    - Owners can unlock again as often as they need. Each one is recorded. Ana may have to wait until the attack stops.
    - People already logged in stay logged in.
14. Liza's own login is locked. Marco can unlock it. If Liza is still logged in on another phone, she can
    unlock it there. If neither is possible, see OWN-1 item 8.
15. The list and the records never show a password, a PIN or a wrong guess.

Out of scope: changing the limits, blocking internet addresses, unlocking by email, alerts about locks.

### OWN-1 The app knows who the main owner is
For: the main owner. Priority: must.

**Why:** today all owners are equal. The app has no main owner, and any owner can switch off another.

1. After the update there is exactly one main owner: the oldest owner account. In the live app that is the first one,
   made by the setup command. The owner view marks that person "Main owner"
   and the others "Co-owner".
2. Before the database changes, a command in the update steps shows the name and email of the account that will be the main
   owner. The server guide then says STOP and check them. Going on to the next step is the yes; the app itself does not ask.
   Example: Liza reads "Liza Cruz, liza@yourcafe.com", sees that it is right, and goes on. If the account is wrong or
   inactive, the guide has her name another owner account during the update, before the app is started again.
3. Changing Liza's name or email, or restarting the app, does not change who is the main owner.
4. Nobody can remove, switch off or demote the main owner in the app, including Liza herself.
5. Marco cannot switch off, switch on, rename or change the email of Liza or any other owner. This also holds if
   he sends the request without the screen. **Today the server allows this.**
6. Owners can still edit and deactivate staff as today.
7. The setup command for the first owner does nothing once an owner exists. Today, running it with another email
   adds an owner with no invitation.
8. Liza forgets her password and her login is locked: the reset command on the server sets a new password and also unlocks
   the login, so she can log in at once. Today the lock stays for up to an hour.
9. Liza leaves the cafe: a second server command names Marco as main owner. From then on he is the only main owner and
   Liza is a co-owner, whom he can remove.
10. The server guide explains both commands, and says that whoever controls the server can use them.

Out of scope: passing the main role to someone else in the app.

### OWN-2 Add a co-owner
For: the main owner, and the new co-owner. Priority: must.

**Why:** today a co-owner is added by typing commands on the server.

1. Liza enters Marco's name, his email twice, and **her own** password. She sees a link and a 6-digit code, once. She
   sends the link herself, and tells Marco the code by phone, not in the same chat. The app sends nothing.
2. Her password is wrong: no invitation is made and she is told so. After 5 wrong tries in 15 minutes even the
   right password is refused for a while. This is the same for OWN-3.
3. The two emails differ: no invitation is made.
4. Until Marco accepts, he has no access: he cannot log in, and he is shown as "Invited", not as an owner.
5. Marco opens the link, types the email it was made for and the 6-digit code Liza told him by phone,
   and chooses his own password. He is now a co-owner and can log in. Liza never sees his password.
6. The link works once. Marco, or anyone he forwarded it to, opens it again later: "This link has already been
   used." No second account is made and his password does not change.
7. Only **accepting** uses up the link. Opening it, or a chat app showing a preview of it, does not.
8. Two people accept at the same moment: exactly one succeeds.
9. The link was forwarded and a stranger opens it: the page does not show Marco's email or the cafe's data. After
   5 wrong emails or codes the invitation is cancelled, and Liza sees that.
10. Liza typed `marko@` instead of `marco@`, twice. Marco types his real email and is refused. Liza sees the typed
    email on the "Invited" line, cancels, and makes a new invitation. Nobody got access.
11. Liza cancels before he accepts: the link says it is no longer valid, and he gets no access. If he accepts at the
    same moment, one of the two wins. If he won, she is told that he is already a co-owner.
12. Made on January 4 at 2:00 PM, it works until January 7 at 1:59 PM. At 2:00 PM it says it has expired.
13. The email already belongs to someone:
    - An active or inactive staff member, or an owner: refused, "Another account already uses this email."
      If Marco also clocks in as staff, he uses another email as co-owner and keeps his staff account for punches and pay.
    - A removed co-owner: refused, and the screen says to restore them instead.
    - Someone with an open invitation or a waiting application: refused until that one is decided or cancelled.
    - Capital letters and spaces around it make no difference.
14. The email was free when Liza invited him, but is taken by the time he accepts: he gets no access and no
    existing account changes.
15. The link or code was lost: it cannot be shown again. Liza cancels the invitation and makes a new one.
16. The app records who invited, cancelled and accepted, and when. Owners can see it.
17. Marco, as co-owner, cannot add a co-owner or cancel an invitation, even by sending the request without the screen.

Out of scope: co-owners with fewer rights, emails from the app, turning a staff account into an owner account.

### OWN-3 Remove and restore a co-owner
For: the main owner. Priority: must.

**Why:** if a partner leaves, their access must stop at once without losing records.

1. Liza taps Remove for Marco, enters her own password and types his email. Only then is he removed.
2. The password is wrong or the typed email does not match: nothing changes, and she is told which one.
3. Marco is logged in on his phone: his very next tap is refused and he is sent to the login page. He cannot log
   in again.
4. Everything Marco did is kept and still shows his name, such as punches and leave he approved.
5. Employee links Marco made stay open, because an owner must still approve those people. If the removed person was the
   main owner before (OWN-1 item 9), their open co-owner invitations are cancelled at the same moment.
6. Before she confirms, the screen says what removal does **not** stop: staff passwords and PINs he knows, tablets
   he paired (Devices page), and Telegram alerts he receives (changed on the server).
7. Marco, as co-owner, sees no Remove or Restore button. If he sends the request anyway, it is refused.
8. Liza cannot remove herself.
9. Liza restores Marco the same way, with her password and his email. He can log in again with his old password.
   Sessions from before the removal stay ended. The screen says: if someone else may know his password, reset it first
   with the server command.
10. Liza taps Remove twice, or her connection drops and she tries again: he is removed once, and she sees the
    true state.
11. Removing and restoring are recorded: who, whom and when.

Out of scope: erasing an owner account, removing for a set time.

### HIRE-1 Make and cancel an employee link
For: owners. Priority: must.

**Why:** the owner now types every new person's details and invents their first password.

1. Liza, or any other owner, makes a link and sends it herself, for example by Messenger. The app sends nothing. She can
   give it a short label, such as "Dina, barista", to tell open links apart.
2. Made on January 4 at 2:00 PM, it works until January 7 at 1:59 PM. At 2:00 PM it says it has expired and to ask the
   owner for a new one.
3. It works for one person. Only **sending the form** uses it up, not opening it or a chat app's preview.
4. The list shows each link's label, who made it, when it ends, and its state: open, waiting for approval, approved,
   rejected, cancelled or expired.
5. Liza cancels an open link: it stops at once. If Dina is filling in the form, her send is refused, she is told
   why, and nothing she typed is stored.
6. Dina sends the form just before Liza taps cancel: Liza is told it was already filled in, and can reject it.
7. The link is shown once. If it is lost, she cancels it and makes a new one.
8. A changed or invented link says only that it is not valid. Many such tries are slowed down, without stopping
   Dina's real link from working.
9. Ana, as staff, cannot make, see or cancel links.
10. The secret part of a link never appears in the server's logs or on the owner's list.

Out of scope: one link for many people, sending by text or email, reminders, changing the 3 days.

### HIRE-2 The new employee fills in the form
For: new employees. Priority: must.

1. Dina opens the link on her phone, without logging in. She enters her name, email, password, PIN, phone, address, and
   an emergency contact's name and phone. All of them are required.
2. Anything missing or wrong is named next to the field, and what she typed stays, except the password and PIN. Examples:
   a 7-character password, a 3-digit PIN, no emergency phone.
3. She types the password and PIN twice. If they differ, nothing is sent.
4. Before sending, she sees this text: "[Café legal name] uses these details to set up your account, to pay and contact
   you, and to call someone in an emergency. The owners can see them. Ask an owner to see or correct them. Please tell your
   emergency contact that you gave us their number." The owner supplies the name; Dina never sees the brackets.
5. After sending: "Sent. The owner will check your details. You cannot clock in yet."
6. Until an owner approves, **nothing is active**: she is not on the tablet, in schedules, timesheets, pay or the
   signing list. If she logs in with her right password, she is told to wait for the owner. A wrong password gets
   the same message as for anyone.
7. The link is opened again after sending, by Dina or someone she forwarded it to: it says the form was already sent.
   It never shows what she entered.
8. The signal drops when she taps send and she tries again: there is one application, never two.
9. The link was forwarded to the wrong person, who fills it in: that person still has no access. Liza sees their
   details, does not recognise them, and rejects.
10. Her email already has an account: "This email cannot be used here. Use another one or ask the owner." It does not
    say whose it is. The link still works. After 10 refused emails on one link, the link is cancelled.
11. Text such as `<b>Dina</b>` shows exactly as typed on every screen.
12. Ana is logged in on the same phone: filling in the form does not log her out or change her account.

Out of scope: photos, IDs, tax or government numbers, bank details, checking that the email or phone is real.

### HIRE-3 The owner approves, then the employee can start
For: owners and new employees. Priority: must.

1. Liza, or any other owner, opens Dina's application and sees her name, email, phone, address and emergency contact. She never sees the
   password or PIN, only that they were set.
2. The screen reminds her to check that this is really the person she sent the link to.
3. She adds position "Barista", start date January 16, 2027, type "probationary" and daily rate ₱600. If one is missing,
   she cannot approve, and the screen says which.
4. She approves: Dina can log in with the password she chose, is on the tablet's name list, and appears in Staff with
   the four details filled in. The rate shows as ₱600.00 from January 16, 2027.
5. Approval does all of it or none. If it fails halfway, Dina is still waiting and no rate or account is left behind.
6. Both documents are published: Dina must sign both on her phone before she can clock in, as in SIGN-4. Her agreement
   shows "Barista", "probationary", January 16, 2027 and 600.00.
7. The documents are not both published: she can clock in right after approval, as today.
8. Carlo filled in a form and Liza does not hire him. She taps Reject, is warned that his details will be erased, and
   confirms: he gets no access, the link stays used, and his details, password and PIN are erased. The app keeps only the
   link's label, the dates and who rejected. If it was a mistake, he needs a new link.
9. Liza and Marco decide at the same moment: the first counts. The other is told it was already decided.
10. The email was taken by another account while she waited: approval is refused with the reason, and she is still waiting.
11. Who approved or rejected, and when, is recorded.
12. The owner view shows how many applications are waiting.
13. Staff who were added before v1.5 keep working with no approval.
14. Ben cannot use a link, so Liza adds him with today's "Add staff" button: he is active at once, without the form or a
    second approval. His phone, address and emergency contact show "not set" until an owner fills them in.
15. The 3 days are only for filling in the form. Dina sends it on January 6 and Liza opens it on January 20: she can still
    approve it.

Out of scope: approving several at once, changing the signing rules.

### DATA-1 New personal details stay private
For: staff and owners. Priority: must.

**Why:** home addresses and a relative's phone number are new in the app, and the relative never agreed to anything.

1. Only owners can see a staff member's phone, address and emergency contact. Ana can see her own, never Ben's.
   Owners change them on the Staff page, also for staff from before v1.5. Dina's mother gets a new number: Dina asks Liza,
   who corrects it. Dina cannot change it herself.
2. They are never sent to the cafe tablet, and are not in the staff list, timesheets, payroll, printouts, the CSV or
   Telegram alerts.
3. They, and the password and PIN, never appear in the server's logs, also when saving fails.
4. Staff who were here before v1.5 have these details empty. The app shows "not set", and nothing is blocked.
5. The address in the form is separate from the address typed when signing. A signed copy never changes.
6. An owner who is removed can no longer see any of it, from that moment.
7. The daily backup now holds these details too. The server guide says so, and that details erased after a rejection stay
   in older backups until those are replaced.
8. Ana resigns and is deactivated: nothing is erased by itself. Owners can still see her details.

Out of scope: staff changing their own details, erasing the details of someone who left, locking single fields with their
own password, an export of personal data.

### FIX-1 The tablet tells the truth about the earlier punch
For: staff. Priority: must. Corrects v1.4 question 1.

1. Liza rejected Eva's 8:00 AM clock-in. Her unanswered 1:00 PM punch is still waiting. At 5:00 PM the tablet says:
   "Saved for an owner to review. You are not clocked in." Below it: "An earlier punch of yours is also waiting for
   the owner. Next time you start work, clock in as usual."
2. The words "Your earlier clock in is also waiting" no longer appear anywhere.
3. Ben's 8:00 AM clock-in is itself waiting: he sees the same new line, which is also true for him.
4. A tablet shows the old line until it is reloaded. Nothing else differs.

Out of scope: naming which punch is waiting.

### FIX-2 A correction does not end the rule early
For: owners and staff. Priority: must. Corrects v1.4 question 2. Adds to PUNCH-1 and SIGN-4.

Ben earns ₱650 and his shift is 8:00 AM to 5:00 PM. His 8:00 AM clock-in and unanswered 1:00 PM punch are waiting. He has
signed since. The owner approves a correction for 2:00 to 3:00 PM and leaves the other two waiting.

1. At 5:00 PM he enters his correct PIN: the punch is saved for review as a clock-out, with the usual message. He is not
   clocked in. Today he is clocked in by mistake.
2. The same happens if only the 8:00 AM clock-in is waiting, and if the 5:00 PM punch was made offline.
3. The rule still ends at midnight, or 60 minutes after an overnight shift ends. A punch on Tuesday at 8:00 AM is a new
   clock-in.
4. Only corrections are ignored. A real punch in between ends the rule, as in v1.4.
5. This fix does not make the 9 hours by itself. The 2:00 to 3:00 PM record is in the way, so approving 8:00 AM with the
   5:00 PM clock-out is still refused as overlapping, and nothing changes. To fix the day, Ben asks for a correction for
   8:00 AM to 5:00 PM, and the owner approves it, replacing the 2:00 to 3:00 PM record, and rejects the three punches. The
   day shows 9 hours and ₱650.
6. Known cost, as in PUNCH-1 item 11: if Ben was really starting work at 5:00 PM, he is told he is not clocked in. He
   enters his PIN again at 5:01 PM and is clocked in.
7. Closing a real forgotten clock-out works exactly as today.

Out of scope: changing how corrections are approved.

### SAFE-2 The update is safe for the live app
For: owners. Priority: must.

**Before the v1.5 live update:** the three safety steps in item 3 must be done. There is no test on the real tablet
(decision 55).

1. On a test copy of v1.4.0 with existing data, every account, shift, punch, request, rate, pay setting and signed document
   is the same after the update. Everyone's password and PIN still work.
2. The test copy has two owners: after the update exactly one is the main owner, the one whose account was made first.
3. A tablet still showing v1.4.0 can send its saved punches, and none are lost. **Not tested on the real tablet; the owner
   accepts this** (decision 55). Instead, before the live update starts:
   - every punch is sent: the tablet shows "Unsynced punches: 0";
   - the cafe is closed, so nobody clocks in or out during the update;
   - a backup is made.

   Example: the cafe is closed, but the tablet shows "Unsynced punches: 1", Ana's clock-out. The update does not start until
   it shows 0. SAFE-1 item 2 stays not tested.
4. After going back to v1.4.0, the app runs on the same database. Waiting applicants and invited co-owners still cannot log
   in, and are not in v1.4.0's staff list, where "Make active again" would let them in.
5. After going back, a removed co-owner still has no access. The rollback notes say that v1.4.0 does not protect the main
   owner, and that invitations do not work until updating again.
6. The rollback steps are in the server guide, `docs/PRODUCTION_UBUNTU24.md`, and `CHANGELOG.md` points there.
7. No links, passwords, PINs or personal details are in the logs of the whole test run.

Out of scope: updating the live server, which the owner does.

## 10. Open questions for v1.5

None. The owner answered all 12 on 2027-01-02. The answers are decisions 37 to 48 in section 9. A new product question goes
here.

## 11. Contract mismatches and needed changes for v1.5

Found by reading `API_CONTRACT.md`, the code of v1.4.0 and the guides. Nothing was changed or run. Only the chief edits the
contract, after the owner approves the exact wording.

### Where today's rules or code do not fit the request

| No. | Today | Why it matters |
|---|---|---|
| M1 | `PUT /staff/:id` also works on owner accounts. Any owner can deactivate, reactivate, rename or change the email of any other owner, including the first. Only deactivating yourself is refused. The screen hides it, the server does not (`api/src/routes/staff.ts`). | Goes against decision 33. A co-owner can lock out the main owner today. **Fix first.** |
| M2 | There is only the role "owner". Nothing stores or returns who is the main owner or who added whom. | OWN-1 |
| M3 | The PIN lock is per tablet, not per person. The contract says so; the request says "locked tablets (staff PIN)". | They agree. The screen must say that everyone is stopped. |
| M4 | Login locks are kept only in memory and under a scrambled email, and a restart lifts them. PIN failures are in the database. There is no way to list or lift either, and no unlock record. | LOCK-1 |
| M5 | The reset command for an owner's password does not lift a login lock. | OWN-1 item 8 |
| M6 | `PUT /me/password` has no limit on wrong current passwords. | The new "enter your own password" steps need a limit. Without one, someone holding an unlocked phone can guess for as long as they like. |
| M7 | Deactivating does not end old sessions for good. If the account is reactivated before they expire (12 hours by default), they work again. | OWN-3 item 9 |
| M8 | `POST /staff` makes an active account at once. Job details and the rate are saved by two other routes, one after the other. | HIRE-3 needs all or nothing. The button itself stays (decision 43). |
| M9 | The user record has no phone, address or emergency contact. The same user shape is returned by `GET /staff` and `GET /me`. | The new details must not be added to that shared shape. |
| M10 | The signing route hides database errors, because they can quote what was being saved. Other routes log the error's message. | The form and approval need the same protection. |
| M11 | The setup command adds another owner each time it runs with a new email, and the server guide tells you to add a co-owner that way. | Goes around the invitation. OWN-1 item 7. |
| M12 | The time limit after a waiting clock-in ends at the next record, also one made by a correction. The contract does not mention this. The front-end mock already holds the punch. | FIX-2 |
| M13 | In use but missing from the contract: `GET /health`, and the errors `EMAIL_TAKEN` (409), `INVALID_CREDENTIALS` (401), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `INVALID_JSON` (400) and `INTERNAL` (500). | Should be added. v1.5 relies on `EMAIL_TAKEN`. |

### What the contract must add or change

| No. | Change | For |
|---|---|---|
| C1 | `PUT /staff/:id`: refuse any change to another owner's account, with an error. | OWN-1 |
| C2 | The owner list says who is the main owner, a co-owner, invited or removed. | OWN-1, OWN-2 |
| C3 | List locks, unlock, and list unlock records. Say what an unlock clears and whether a restart lifts a lock. | LOCK-1 |
| C4 | Co-owner invitations: make, list, cancel, accept. Only the main owner makes and cancels them. Accepting needs no login, but needs the email and the 6-digit code. Five wrong tries cancel it. | OWN-2 |
| C5 | Remove and restore a co-owner. Sessions end at once and never return. Any open co-owner invitations they made are cancelled. | OWN-3 |
| C6 | One rule for wrong own-password checks, used in C4, C5 and `PUT /me/password`. | OWN-2, OWN-3 |
| C7 | Employee links: make (with a label), list, cancel, and send the form without login. Opening a link never uses it up. Limits for guessed links. | HIRE-1, HIRE-2 |
| C8 | Applications: list, approve with all four job details in one step, reject and erase. What a waiting person sees when logging in. | HIRE-3 |
| C9 | Personal details: field rules, who can read and change them, and every response that must not include them. | DATA-1 |
| C10 | New errors for links: not valid, expired, already used, cancelled; and for an application already decided. | All |
| C11 | Secrets never returned twice or logged: add link secrets and the 6-digit code to the "never return or log" line. The link and code are shown once, when made. | OWN-2, HIRE-1 |
| C12 | The wording below. | FIX-2 |
| C13 | The missing route and errors of M13. | Existing behaviour |
| C14 | Server commands: the setup command does nothing once an owner exists, the reset command also unlocks the login, and a new command names another owner as main. How the update picks the main owner, and a command that shows who it will be before the update. | OWN-1 |

FIX-1 needs no contract change: that line is only on the tablet's screen, and the server's message stays the same.

The questions are answered, so the exact wording for C1 to C11, C13 and C14 can now be written for the owner to approve. The
C12 wording is ready below. The owner has not approved it yet:

```markdown

## Approved corrections after a held "in" (v1.5)
Adds to the held "in" rules of v1.3 and v1.4.
- A time entry made by an approved correction does not count as the
  person's punch and does not shorten the time limit of a held "in".
- That limit is the first Asia/Manila midnight after the held "in", or
  60 minutes after the scheduled end of an overnight shift.
- A real punch in between still ends the rule, as before.
- Automatic closing of open time entries does not change.
```

### Other files that must follow

- `docs/PRODUCTION_UBUNTU24.md`: the "Co-owner" step, the forgotten password step, who is the main owner, backups.
- `docs/PROCESS_FLOWS.md` and `docs/SPECIFICATION.md`: adding staff, owner access, security and privacy.
- `ROADMAP.md`: the two fixes under "Later release" move to v1.5.

## 12. What is still needed from the owner for v1.5

**Before work starts**
1. Approve the C12 wording in section 11.
2. Approve the exact wording for the other contract changes, once it is written.

**Before the v1.5 live update**
3. Close the cafe, check that the tablet shows "Unsynced punches: 0", then make a backup. If it does not show 0, or the
   backup fails, do not start the update. No practice copy or tablet test is needed (decision 55). SAFE-1 item 2 stays not
   tested.
4. Give the cafe's legal name for the text on the employee form (HIRE-2 item 4). A lawyer may want to read that text.
5. At the STOP step of the update, check the main owner's name and email. Going on is your yes.

**Later, not blocking v1.5**
6. Ask a lawyer or accountant how long to keep the details of someone who left (decision 46).

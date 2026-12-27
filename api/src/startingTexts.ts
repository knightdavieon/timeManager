/** The approved starting texts, shown to the owner until the first version is published. */
export const STARTING_TEXTS = {
  contract: {
    title: 'Employment Agreement',
    text: `This agreement is made on the date signed below between [Café legal name], [address], represented by
[owner name] (the "Café"), and {{name}} (the "Employee").

1. Position and start
- Position: {{position}}
- Start date: {{startDate}}
- Type: {{employmentType}}. If probationary, it lasts [number, not more than 6]
  months. The standards for becoming regular are: [list them; explain them on the first day].

2. Duties
Prepare and serve orders, handle payments honestly, keep the work area clean, follow food safety
and hygiene rules, care for Café equipment, and do related tasks reasonably assigned.

3. Schedule and attendance
- Work days, hours and rest day follow the posted shift schedule.
- Clock in and out yourself on the Café tablet with your own PIN. Never share your PIN or clock
  in for someone else.
- Tell an owner as soon as possible if you will be late or absent.
- Forgotten or wrong punches must be reported through a correction request within the same
  cut-off.

4. Pay
- Daily rate: PHP {{dailyRate}}.
- Cut-offs: 1st to 15th, and 16th to the end of the month. Pay date: [days].

5. Leave
Unpaid leave must be requested ahead and approved by an owner. Leave required by law applies.

6. Conduct
- Treat customers and co-workers with respect.
- No theft, dishonesty, harassment, violence, or being under the influence at work.
- Follow dress, grooming and phone-use rules: [details].

7. Confidentiality
The Employee will sign and follow the separate Non-Disclosure Agreement.

8. Discipline and ending employment
Discipline and dismissal follow the just or authorized causes and the due process required by
Philippine law. An Employee who resigns gives 30 days' written notice, unless the law allows less.
Café property is returned on the last day.

9. Personal data
The Café records the Employee's name, attendance, schedule, leave and pay details to run the
business and meet legal duties, and protects them as the Data Privacy Act of 2012 requires. The
Employee may ask to see or correct this information.

10. General
Philippine law applies. Nothing here takes away a right the law gives the Employee. Changes must
be in writing.`,
  },
  nda: {
    title: 'Non-Disclosure Agreement',
    text: `Between [Café legal name] (the "Café") and {{name}} (the "Employee"),
dated the date signed below.

1. Confidential information
Anything the Employee learns through work that is not public, including:
- Recipes, ingredients, ratios, preparation and brewing methods, and recipe books or notes
- Menu items and promotions not yet released
- Suppliers, prices, costs and margins
- Sales figures, business plans and security details (codes, passwords, cash handling)
- Personal information about customers and co-workers

2. The Employee agrees to
- Use this information only to do Café work.
- Not share, post, copy, photograph or record it without an owner's written permission.
- Not use it to make or sell products for themselves or for another business.
- Tell an owner promptly if it is lost or disclosed.
- Return or delete all copies when employment ends.

3. Not confidential
Information that is already public through no fault of the Employee, that the Employee lawfully
knew before, general skills and experience gained at work, and disclosures required by law or made
to report a violation to a government agency.

4. How long
During employment and for 2 years after it ends. Secret recipes stay confidential for as long
as they are not public.

5. If broken
The Café may take disciplinary action following due process, and may seek damages or a court order
as the law allows.

6. General
This does not stop the Employee from working elsewhere. Philippine law applies. If one part is
invalid, the rest still applies.`,
  },
};

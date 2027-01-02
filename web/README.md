# web (TimeManager frontend)

React + Vite + TypeScript.

## Run

```bash
cd web
npm install
cp .env.example .env   # optional, defaults to mock mode
npm run dev            # http://localhost:5173
```

## Commands

| Command             | What it does                    |
| ------------------- | ------------------------------- |
| `npm run dev`       | Dev server with hot reload      |
| `npm test`          | Run tests once (Vitest)         |
| `npm run typecheck` | TypeScript check                |
| `npm run build`     | Type check and production build |

## API mode

- `VITE_API_MODE=mock` (default): an in-browser fake backend (`src/api/mock.ts`). No server needed.
  Demo logins are shown on the login page:
  - Owner: `owner@cafe.test` / `owner1234`
  - Staff: `staff@cafe.test` / `staff1234`
  - Co-owner: `marco@cafe.test` / `marco1234` (the owner above is the main owner)
  - Disabled: `inactive@cafe.test` / `inactive1234`
  - Staff who is currently clocked in: `bea@cafe.test` / `bea12345`
  - Five wrong passwords for one email block its login for 15 minutes. Reloading the page clears this.
  - Sample time entries include one closed at midnight and one closed at the end of an overnight shift
  - Kiosk (`/kiosk`): pairing code `123456` (`000001` acts expired, `000002` already used), PINs `1234` (Sam Staff) and `5678` (Bea Barista).
    Online punches live in memory and reset on reload; the pairing and unsent saved punches are remembered.
    Three sample punch issues are under `/owner/punch-issues`. Approving Sam's clock in approves the clock out too.
    Bea's has no In or Out. Bea is clocked in, so approving it as In only saves the answer; change it to Out to apply it.
  - Requests: staff file them on the kiosk (**Fix my hours**, **Ask for leave**) and the owner decides under `/owner/requests`.
    Three sample corrections and one leave request are there. Tick the records a correction replaces, or none to add the hours.
    Bea's correction overlaps a record, so approving it is refused unless that record is ticked.
    The pay period follows the cutoff day in the pay settings. Requests need a connection and are never saved on the tablet.
  - Pay: rules, daily rates and holidays are under `/owner/pay-settings`, the cutoff report under `/owner/payroll`.
    Choose **Previous cutoff** for the samples: Sam has short time to decide, a day to check and 3 hours on
    a rest day that need an amount, and Bea has overtime that offsets short time. The mock's pay math is only for trying the screens; the backend decides the real amounts.
  - Links: `/join#demo-join` opens the form for a new employee, and `/join-owner#demo-owner` a co-owner invitation for
    `nina@cafe.test` with code `246810`. A link you make yourself is forgotten when it opens in another tab, because that is
    a reload. Dina is waiting for approval under `/owner/new-employees`: her login (`dina@cafe.test` / `dina1234`) says so.
  - Locks: log out, type a wrong password five times for `staff@cafe.test`, then log in as owner without reloading and open
    `/owner/locks`.
  - Documents: `/owner/documents` starts with both documents unpublished, so everyone can clock in. To try signing, replace the
    [brackets] and publish, set the job details under **Staff > Manage**, then log out and log in as staff without reloading.
    Once both are published, an unsigned person cannot clock in on the kiosk. Reloading the page clears all of it.
- `VITE_CAFE_LEGAL_NAME`: the cafe's legal name in the privacy text of the new employee form. Set it in `web/.env` before
  `npm run build`, and build again after a change. Without it the text says "This cafe". It is not a secret.
- `VITE_API_MODE=live`: calls `/api`, which the dev and preview servers proxy to `API_PROXY_TARGET`
  (default `http://127.0.0.1:3000`). Restart `npm run dev` after changing `.env`.

## Try offline use

The service worker exists only in the production build, and browsers allow it (and the PIN encryption) only on
**HTTPS or localhost**. A tablet opening `http://192.168.x.x` can punch online but cannot work offline.

```bash
npm run build
npm run preview        # http://localhost:4173
```

1. Open `http://localhost:4173/kiosk` and pair it. Wait until the names show, so the app is stored.
2. In Chrome DevTools, open **Network** and choose **Offline**.
   Stopping `npm run preview` also shows that the page opens without a server.
3. Reload. The kiosk still opens. Pick a name, tap In or Out, and enter a PIN: the punch is saved, not confirmed.
   In or Out is asked only when a punch has to be saved. If an online punch gets no clear answer, it is asked after
   the PIN. That punch is already saved by then. Without an answer, or after a reload, it is sent as "unknown" and
   the owner picks In or Out.
4. Go back online. Saved punches are sent at once, or within a minute.

This works in mock mode and live mode. Mock mode makes a new encryption key on every reload, so a punch saved before a
reload goes to the mock server with an unknown key. It is still removed from the tablet.

On an Android tablet, open the HTTPS address in Chrome and choose **Add to Home screen** > **Install**. Installing also
makes Chrome more likely to protect saved punches. Clearing the browser's site data deletes unsent punches.

A new version downloads in the background and starts only when the kiosk is on the names screen.

## Layout

- `src/api/` — contract types, typed client for every endpoint in `API_CONTRACT.md`, fetch and mock transports
- `src/auth/` — session (token in localStorage), `RequireRole` route guard
- `src/pages/owner/` — `/owner/dashboard` (landing page), `/owner/timesheet/print` (print or save as PDF), `/owner/shifts`, `/owner/bulk-shifts`, `/owner/timesheet`, `/owner/punch-issues`, `/owner/requests`, `/owner/payroll`, `/owner/pay-settings`, `/owner/staff`, `/owner/documents` (publish, who has signed, signed copies), `/owner/documents/signed/:staffId/:id` (print), `/owner/new-employees` (links, approvals), `/owner/owners`, `/owner/locks`, `/owner/devices`, `/owner/settings`, `/owner/password`
- `src/pages/staff/` — `/staff/shifts`, `/staff/hours`, `/staff/documents` (landing page while something needs signing), `/staff/documents/signed/:id`, `/staff/details`, `/staff/password`
- `src/pages/public/` — `/join` and `/join-owner`, opened from a link without a login. The secret is after the `#`; never store or log it
- `src/styles.css` — the chosen look from `mockups/chosen/`; colours are named at the top and checked for contrast
- `src/branding/` — loads the logo and shows it beside the app name
- `src/components/`, `src/hooks.ts` — shared pieces (week calendar, confirm button, loading and saving)
- `src/kiosk/` — shared tablet page (`/kiosk`): pairing, name picker, PIN pad, who-is-in. Uses only the device token
  (localStorage), never a staff/owner login. `punchStore.ts` keeps unsent punches in IndexedDB, `submitPunch.ts` decides
  between online and saved, `sync.ts` and `useSync.ts` send them. `RequestFlow.tsx` files corrections and leave, online only
- `sw/sw.js` — service worker for `/kiosk` only; `vite.config.ts` fills in the file list at build time
- `public/` — app manifest and icons
- `src/cutoff.ts`, `src/money.ts` — cutoff dates; pesos on screen, whole centavos in data
- `src/time.ts` — display helpers; times are UTC in data, shown in Asia/Manila

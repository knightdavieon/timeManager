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
  - Disabled: `inactive@cafe.test` / `inactive1234`
  - Staff who is currently clocked in: `bea@cafe.test` / `bea12345`
  - Sample time entries include one closed at midnight and one closed at the end of an overnight shift
  - Kiosk (`/kiosk`): pairing code `123456` (`000001` acts expired, `000002` already used), PINs `1234` (Sam Staff) and `5678` (Bea Barista).
    Punches live in memory and reset on reload; the pairing is remembered.
- `VITE_API_MODE=live`: calls `/api`, which the dev server proxies to `API_PROXY_TARGET`
  (default `http://localhost:3000`). Restart `npm run dev` after changing `.env`.

## Layout

- `src/api/` — contract types, typed client for every endpoint in `API_CONTRACT.md`, fetch and mock transports
- `src/auth/` — session (token in localStorage), `RequireRole` route guard
- `src/pages/owner/` — `/owner/shifts`, `/owner/bulk-shifts`, `/owner/timesheet`, `/owner/staff`, `/owner/devices`, `/owner/settings`
- `src/pages/staff/` — `/staff/shifts`, `/staff/hours`, `/staff/password`
- `src/branding/` — loads the logo and shows it beside the app name
- `src/components/`, `src/hooks.ts` — shared pieces (week calendar, confirm button, loading and saving)
- `src/kiosk/` — shared tablet page (`/kiosk`): pairing, name picker, PIN pad, who-is-in. Uses only the device token
  (localStorage), never a staff/owner login
- `src/time.ts` — display helpers; times are UTC in data, shown in Asia/Manila

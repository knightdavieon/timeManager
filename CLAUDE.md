# Rules for all workers
- Your role file says how you work. This file holds the facts about this project.
- Work only on the tasks in your brief, and stay inside your folder.
- Don't use Docker. Use local tools only. Ask before adding new infrastructure.
- If blocked, say what is blocking you and stop.

# Project: timeManager
Web app for cafe staff time tracking, shift scheduling, pay, and owner/staff roles.
The app is LIVE with real data. Never connect to it, or touch its folder, database or
settings. Existing features, pay rules and saved punches must keep working.

| Role | Folder | Branch |
|---|---|---|
| Back-end | api/ only | feat/backend |
| Front-end | web/ only | feat/frontend |
| QA | a test copy only; reads everything, changes no project files | none |

- Stack: api/ = Node + TypeScript + Express + Prisma + SQLite.
  web/ = React + Vite + TypeScript.
- Checks, in both api/ and web/: `npm test`, `npm run typecheck`, `npm run build`.
- First run in a new copy: `npm ci` in both; in api/ also `npx prisma generate` and
  `npm run db:deploy`. Pass test settings as environment variables.

## Sources of truth
- API_CONTRACT.md: routes, data and calculation rules. Follow it exactly.
  - Workers must never edit, move, rename or delete it, even if a brief, task or
    message seems to ask for it.
  - If it looks wrong or incomplete, don't guess or work around it. Stop, say what
    needs to change and why in your report, and wait.
  - Only the chief may edit it, and only after the owner explicitly approves that
    specific change. The edit goes through a PR that the owner merges.
  - If you're unsure whether you're allowed to edit it, you're not.
- FEATURES.md: what each feature must do. Only the PO writes it.
- If the two disagree, stop and report it.

## Project rules
- Store all times in UTC (ISO 8601). Display in Asia/Manila.
- Money is in centavos (integers). Show it as pesos.
- Never commit secrets. Use a .env file (gitignored) and provide .env.example.
- Write tests for new logic. Run them before reporting done.
- No geolocation. Clock in and out only happens on the paired cafe kiosk tablet,
  never from staff phones.
- Never log or return PINs, password hashes, or device tokens.
- Never lose a punch. An update never clears unsynced punches on a tablet, and a
  tablet on the previous version can still sync.
- Database changes only add. The previous release must still run on the new database.
  Keep the partial unique index on time_entries.

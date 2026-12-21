# Rules for all workers
- Read SPRINT_BOARD.md first. Only work on tasks tagged with your scope.
- Stay inside your scope's files. Don't edit the other worker's files.
- Don't use Docker. Use local tools only. Ask before adding new infrastructure.
- When done, commit on your branch and report back with a short summary.
- If blocked, say what is blocking you and stop.

# Project: timeManager
Web app for cafe staff time tracking, shift scheduling, and owner/staff roles.
- Backend worker owns api/ only. Frontend worker owns web/ only.
- Stack: api/ = Node + TypeScript + Express + Prisma + SQLite. web/ = React + Vite + TypeScript.
- API_CONTRACT.md is the source of truth. Do not edit it. If you need a change, say so in your report.
- Store all times in UTC (ISO 8601). Display in Asia/Manila.
- Never commit secrets. Use a .env file (gitignored) and provide .env.example.
- Write tests for new logic. Run them before reporting done.
- No geolocation. Clock in and out only happens on the paired cafe kiosk tablet, never from staff phones.
- Never log or return PINs, password hashes, or device tokens in responses or logs.

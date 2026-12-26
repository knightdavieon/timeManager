# Batch 12 brief: frontend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Auth: login limits". If not, report it
and stop. Read CLAUDE.md and API_CONTRACT.md first. Only touch files under `web/`.
No new dependencies. Do not change the contract. This app is about to hold real data.

## F22 - owner changes own password
Add a "Change password" page for owners (reuse the staff one and `PUT /me/password`).

## F23 - too many attempts
Login shows a plain "too many attempts, try again later" message for TOO_MANY_ATTEMPTS.
Keep mock mode in step. Point the default dev and preview proxy at `http://127.0.0.1:3000`
(also in `.env.example`).

Done means: tests, typecheck and build pass. Commit and report briefly.

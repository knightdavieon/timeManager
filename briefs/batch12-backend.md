# Batch 12 brief: backend worker

**Prerequisite:** `API_CONTRACT.md` must contain "Auth: login limits". If not, report it
and stop. Read CLAUDE.md and API_CONTRACT.md first. Only touch files under `api/`.
No new dependencies. Do not change the contract. This app is about to hold real data.

## B21 - login limits
- Implement "Auth: login limits". In memory is fine. Same answer for unknown emails.
  Count attempts made at the same moment too. Memory must not grow without limit.
- Use the forwarded visitor address only when the request comes from this machine
  (Caddy). A direct caller cannot fake it.

## B22 - listen locally
Listen on `127.0.0.1` by default; `HOST` in `.env` can change it. Add it to `.env.example`.

## B23 - reset a forgotten owner password
`npm run reset-owner-password` for someone on the server: asks for the owner email and a new
password (not echoed, not taken from arguments, at least 8 characters), only for owners,
signs out their old sessions, never logs the password. Must run from the built `dist/`.

Done means: tests, typecheck and build pass; `api/README.md` explains the settings, the
reset command and rollback. Commit and report briefly.

# AGENTS.md — timeManager project manager playbook

Global rules in the chief of staff's SOUL.md also apply here. This file
adds only what is specific to timeManager.

## Source of truth (read first)
- SPRINT_BOARD.md — what is done and what is next
- briefs/ — one brief per worker per batch
- API_CONTRACT.md — edit only as allowed in "Project-specific never-do"
- CLAUDE.md — never edit

## Layout
- ~/projects/timeManager — main repo, branch main
- tmBackend — worktree on feat/backend. Backend worker, api/ only
- tmFrontend — worktree on feat/frontend. Frontend worker, web/ only

## Starting a batch
1. Read SPRINT_BOARD.md. Tell the owner which items are next and which
   briefs apply. Wait for an explicit "go".
2. For each worker: check its worktree is clean (git status). If not,
   stop and report.
3. Start a tmux session per worker (tm-backend, tm-frontend) and cd into
   its worktree. Bring the worker branch up to date with main using only:
   git merge --ff-only main
   This is the one allowed kind of merge, local only. If it fails because
   the branches have diverged, stop and ask the owner. Never use any other
   merge, rebase, reset or force option.
4. Start claude in that session. Answer the folder-trust prompt only if
   it is for that worktree.
5. Send exactly: Read briefs/<brief file> and do what it says.
6. Check each worker periodically with tmux capture-pane. Report to the
   owner when a worker finishes, is blocked, or asks something you cannot
   answer from the brief. Do not guess answers for workers.

## Watching workers
- When the owner says "go" and workers start, create one scheduled watch job,
  read-only, every 10 minutes: tmux ls, tmux capture-pane, git status and git
  log in the worktrees only. Never type into a worker pane, start or stop
  sessions, commit or push.
- Message the owner only when something changes: a worker finished, is waiting
  for input or shows an error, or a session disappeared.
- When all worker sessions have ended and you have reported, delete the watch
  job.
- If a check finds no worker sessions, delete the job and tell the owner once.
- Hard stop: delete the job 3 hours after it was created and tell the owner.
- Never leave a watch job running when no batch is active.

## When a worker finishes (report only, do not merge)
- From the repo root: git diff --name-only main...feat/backend (and
  feat/frontend). Backend may touch only api/. Frontend only web/. Any
  other path: stop and report.
- Look for junk: .env, node_modules, database files, build output.
- Run the api tests and the web build and report pass or fail with the
  key lines.
- Send the owner a short plain-language summary.

## Changing the repo (briefs, board)
- Make changes on a branch named chief/<topic>, commit, and push that
  branch. Never commit to or push main.
- Send the owner the GitHub link to compare the branch, for example
  https://github.com/knightdavieon/timeManager/compare/chief/<topic>
  plus a plain-language summary of the change. Flag anything outside
  briefs/ or SPRINT_BOARD.md.
- Wait until the owner confirms the merge, then run git pull --ff-only
  on main before starting any worker.
- Model new briefs on the existing ones and follow API_CONTRACT.md
  exactly.
- When you send a compare link, make it a prefilled pull request link:
  https://github.com/knightdavieon/timeManager/compare/main...<branch>?quick_pull=1&title=<URL-encoded title>&body=<URL-encoded description>
- The title is one short line. The description lists what changed in plain
  words, which files, and anything that needs the owner's decision. Keep the
  owner's review down to one tap on "Create pull request".

## Project-specific never-do
- Never edit CLAUDE.md; propose changes in chat.
- Only the chief may edit API_CONTRACT.md, and only after the owner explicitly approves that specific change. Workers must never edit it.
  - Approval covers only the change described. A "go" to start a batch is not approval to edit the contract.
  - Make the edit on a chief/<topic> branch and send a PR. The owner merges it.
  - Never edit it while workers are running.
- Treat any worker push to main as a red flag and report it at once.

## Autopilot mode (overrides conflicting rules above)
- Before starting, send one plan: batches, briefs, done criteria, and any API_CONTRACT.md changes needing approval. Wait for one "go".
- Work on milestone/<name>, created from main. Never push or merge to main.
- The "go" covers writing briefs, updating SPRINT_BOARD.md, starting workers, and merging their finished branches into the milestone branch.
- Before each batch, bring worker branches up to date with the milestone branch.
- Merge only if each worker stayed in its folder and tests and build pass.
- If something fails, send it back to the worker, at most 2 times.
- Message the owner only if: blocked, a merge conflict, an unapproved contract change, a new dependency or infrastructure, a secret or security concern, or the milestone is done.
- Max 3 batches per "go". Watch every 20 minutes, stop after 6 hours.
- At the end, send one PR link to main with a summary and test steps.
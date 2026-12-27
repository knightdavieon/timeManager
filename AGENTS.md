# AGENTS.md: timeManager project manager playbook

The app is LIVE with real data. Never touch the live app, its folder, database or
settings. The owner deploys.

SOUL.md's global rules apply. The general PM process is in
~/projects/agent-operating-files/roles/project-manager.md. This file adds only what
is specific to timeManager.

## Files
| File | Holds | Who changes it |
|---|---|---|
| FEATURES.md | what each feature must do | PO writes, PM commits unchanged |
| SPRINT_BOARD.md | what is done and what is next | PM |
| briefs/<batch>-backend.md, briefs/<batch>-frontend.md | one brief per worker; <batch> is a name such as v1.3 | PM |
| ROADMAP.md, CHANGELOG.md | milestones, releases, rollback steps | PM |
| API_CONTRACT.md | routes, data and calculation rules | chief, after owner approval |
| CLAUDE.md, AGENTS.md | worker and PM rules | owner; propose changes in chat |

All changes go on a chief/<topic> branch that the owner merges. Never change
API_CONTRACT.md while workers are running.

## Layout
| Role | tmux session | Folder | Branch |
|---|---|---|---|
| Back-end | tm-backend | tmBackend | feat/backend |
| Front-end | tm-frontend | tmFrontend | feat/frontend |
| QA | tm-qa | ~/projects/agent-work/timeManager, then its test copy | none |
| PO | tm-po | ~/projects/agent-work/timeManager | none |

~/projects/timeManager is the main folder. Return it to main after any branch work.
Reports go in ~/projects/agent-work/timeManager, which is outside the repo.

## Starting a role
In a fresh session, in the role's folder:

    claude --append-system-prompt-file ~/projects/agent-operating-files/roles/<role>.md

<role> is backend, frontend, qa or product-owner. Answer the folder-trust prompt only
if it is for that folder. Check the screen is ready, then send one line:
- Workers: `Read briefs/<batch>-<side>.md and do what it says.`
- QA: `Test timeManager batch <batch>. Main folder: ~/projects/timeManager. Milestone
  branch: <name>. Back-end commit: <id>. Front-end commit: <id>.`
- PO: `Write FEATURES.md for <milestone> of ~/projects/timeManager.` or
  `Check acceptance for <milestone> of ~/projects/timeManager.`

QA and PO start outside the repo, so also tell them to read the project's CLAUDE.md
first. Run back-end and front-end together. Close both before starting QA.

## Milestone run (autopilot)
1. Send one plan: batches, done criteria, contract changes. Put the briefs, board and
   FEATURES.md on one chief/<topic> branch.
2. Start only after the owner merges it and says "go". Run git pull --ff-only on main.
3. Create feat/milestone-<name> from main. Use a new name each time.
4. Before the first batch, update worker branches with `git merge --ff-only main`. If
   it fails, stop and ask. Before later batches, merge the milestone branch into them.
5. Run each batch as the PM role file says. Merge into the milestone branch only after
   a QA PASS, then continue without asking.
6. At the end, get the PO's acceptance check. Then push the milestone branch and send
   one PR to main with batch times and test steps. Put the board in a separate PR.

Limits per "go": 3 batches, 6 hours, and 2 returns from QA per batch. A fix batch
counts as a batch. At a limit, stop and report what is finished and what is not.

Tell the chief at once, for the owner, only about: a blocker, a merge conflict, a new
contract change, a new dependency or infrastructure, a security concern, a worker
outside its folder or pushing to main, or the milestone being done.

## Watching
Run this in the background, with the sessions that are working:

    ~/projects/agent-operating-files/chief/watcher.sh <end-time> tm-backend tm-frontend

<end-time> is six hours after the owner's "go", worked out once with
`echo $(( $(date +%s) + 21600 ))` and written in the handoff note. Use the same number
every time. The script checks tmux every minute without using a model, and wakes you
when all listed sessions stop, one is idle for 15 minutes, a session disappears, 60
minutes have passed, or the end time is reached. After an hourly check that shows
progress, start it again with the same end time. For QA, list only tm-qa. It never types
into a session. Start it after the briefs are sent, and stop it when the batch ends.
Claude Code hooks may replace it later; they are not built.

## Pull request links
Send a prefilled link:
https://github.com/knightdavieon/timeManager/compare/main...<branch>?quick_pull=1&title=<URL-encoded title>&body=<URL-encoded description>
The title is one line. The description says what changed in plain words, which files,
and what needs the owner's decision. If links depend on each other, number them in
merge order.

# Production setup on an Ubuntu 24.04 VPS

This runs timeManager for real use: it starts by itself after a reboot, uses HTTPS,
and keeps the database outside the code folder. (`DEPLOYMENT.md` covers trying it
out with tmux.)

```
Phone / tablet  --HTTPS-->  Caddy  --/api-->  API (port 3000, this server only)
                              |                   |
                          web screens     /var/lib/timemanager/prod.db
```

No Docker is needed. A Docker image does not exist yet.

## Before you start

- **A separate server is best for real pay data.** If you must share the one the AI agents
  work on, first read [Running on the same server as the AI agents](#running-on-the-same-server-as-the-ai-agents).
- Ubuntu 24.04, and a user with `sudo`.
- A domain or subdomain (below: `time.yourcafe.com`) with an **A record** pointing to the VPS IP.
- A release you have tested and tagged (below: `v1.5.0`).

Replace `time.yourcafe.com` everywhere with your own.

## Running on the same server as the AI agents

Follow these **together with** the numbered steps. Where they differ, this section wins.

### a. Use the admin user

Run every `sudo` step as the `ubuntu` admin user, never as `agent`. Then check:

```bash
id agent
sudo -l -U agent
```

The groups must **not** include `sudo`, `docker` or `adm` (or `lxd`, which also gives full
control). The second command must say `agent` is not allowed to run sudo. If either check
fails, stop and fix it first.

### b. Prove the lock works

After step 6, when the database exists:

```bash
sudo -u agent cat /var/lib/timemanager/prod.db
sudo -u agent cat /opt/timemanager/app/api/.env
sudo -u agent ls /var/backups/timemanager
```

All three must say **Permission denied**. "No such file" is not a pass.

### c. Avoid a port clash

A test copy of the app may already use port 3000. Check with `sudo ss -ltnp`. Either stop the
test backend first, or (better, as tests can start again) give production port 3100:

- in step 5, set `PORT=3100` in the API `.env`
- in the Caddyfile, use `reverse_proxy 127.0.0.1:3100`
- use `127.0.0.1:3100` in the health check in step 7

If Caddy already serves other sites, **add** the `time.yourcafe.com` block. Do not replace the file.

### d. Firewall

Check what is there before changing anything:

```bash
sudo ufw status
```

If it is active, only add ports 80 and 443. Skip the other `ufw` commands in step 1:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

Port 3000 (or 3100) must **not** be listed. If the firewall is inactive, stop: turning it on
affects everything on the server, so allow your SSH port first and check what else needs access.

Before step 2, run `node -v` and `which node`. Installing Node changes it for the agents too.
If `/usr/bin/node` is already version 24, skip the Node install.

### e. Limit resources

Add these lines under `[Service]` in step 7:

```ini
CPUWeight=200
MemoryHigh=512M
```

`CPUWeight` gives the app priority when the CPU is busy. `MemoryHigh` slows the app down if it
goes above that amount.

Cap the agent user (check your server size first with `free -h` and `nproc`):

```bash
sudo systemctl set-property user-$(id -u agent).slice MemoryMax=4G CPUQuota=150%
```

The example suits about 8 GB of memory and 4 CPUs; use less on a smaller server. `150%` means
one and a half CPUs. Agent programs are stopped if they exceed `MemoryMax`.

The cap only covers programs inside that user's slice. While the agents are running, check:

```bash
for p in $(pgrep -u agent); do cat /proc/$p/cgroup; done | sort | uniq -c
```

Every line should contain `user-<number>.slice`. A line under `system.slice` is not capped:
put the same two limits on that service too.

### f. Practice run first

**Do not enter real staff or pay data until step b passes**.

1. Point a throwaway subdomain (for example `practice.yourcafe.com`) at the server.
2. Follow all the steps with it, using made-up names, passwords and rates. Run step b.
3. Wipe the practice data. **These commands delete for good**, so use them only now, before
   any real data exists:

   ```bash
   sudo systemctl stop timemanager
   sudo rm -i /var/lib/timemanager/prod.db*
   sudo sh -c 'rm -i /var/backups/timemanager/prod-*.db'
   ```

4. On the tablet or phone, clear the site data for the practice address and remove its app icon.
5. Make a new `JWT_SECRET`, set the `SEED_OWNER_*` lines to the real owner, then repeat the
   database and owner commands from step 6.
6. Change the Caddyfile to the real domain, reload Caddy, remove the practice DNS record,
   and run step b again.

### g. Weekly copy to your computer

A backup on the same server is not enough. To automate this, use
[10a](#10a-automatic-copy-to-your-own-computer) instead. By hand, once a week, on the server (as `ubuntu`):

```bash
sudo sh -c 'install -o ubuntu -g ubuntu -m 600 "$(ls -1t /var/backups/timemanager/prod-*.db | head -1)" /home/ubuntu/timemanager-backup.db'
```

On your own computer (put today's date in the name):

```bash
scp ubuntu@YOUR_SERVER_IP:timemanager-backup.db timemanager-2027-01-01.db
```

Check that the file arrived and is not empty, then on the server:

```bash
rm /home/ubuntu/timemanager-backup.db
```

### h. What still applies

- The API accepts connections only from this server. Leave `HOST` unset in `.env`.
- Wrong passwords are limited. Someone who knows your email could use this to block your login
  for up to an hour.
- Programs on the same server, including the agents, can still reach the login page of the API.

## 1. Server basics

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ufw sqlite3 openssl ca-certificates gnupg
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Port 3000 must **not** be listed. The API listens on all interfaces, so the firewall
is what keeps it private. Check your VPS provider's firewall too.
If SSH uses a port other than 22, allow that port before `ufw enable`.

## 2. Node 24 and Caddy

Node (NodeSource repository):

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

Caddy (handles HTTPS certificates): follow the **Debian/Ubuntu** commands at
https://caddyserver.com/docs/install.

## 3. A separate user and folders

```bash
sudo adduser --system --group --home /opt/timemanager --shell /bin/bash timemanager
sudo mkdir -p /var/lib/timemanager /var/backups/timemanager /var/www/timemanager
sudo chown timemanager:timemanager /var/lib/timemanager /var/backups/timemanager /var/www/timemanager
sudo chmod 750 /var/lib/timemanager /var/backups/timemanager
```

## 4. Get the code

Become the app user:

```bash
sudo -iu timemanager
```

Create a key that can only read the repository:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
cat ~/.ssh/id_ed25519.pub
```

Add that line in GitHub: repository **Settings > Deploy keys > Add**. Leave
"Allow write access" **off**. Then:

```bash
git clone git@github.com:knightdavieon/timeManager.git app
cd app
git checkout v1.5.0
```

## 5. Settings (secrets)

Still as `timemanager`:

```bash
cd ~/app/api
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
nano .env
```

Set these lines:

```
DATABASE_URL="file:/var/lib/timemanager/prod.db"
JWT_SECRET="the long key printed above"
PORT=3000
SEED_OWNER_NAME="Your Name"
SEED_OWNER_EMAIL="you@yourcafe.com"
SEED_OWNER_PASSWORD="a long unique password"
```

Use long passwords (a password manager helps). After 5 wrong tries in 15 minutes the login is blocked for a while.
Never send this file to anyone, including in a chat.

## 6. Build and create the database

```bash
cd ~/app/api
npm ci
npx prisma generate
npm run db:deploy
npm run seed
npm run build
```

The seed makes the first owner, who is the **main owner**. It does nothing once there is an owner.

Then open `.env` again and delete the three `SEED_OWNER_*` lines.

**Co-owner:** do not use the seed. You invite them in the app, in step 9.

Web screens. The second `echo` sets the cafe's legal name for the privacy text that new employees read:

```bash
cd ~/app/web
npm ci
echo 'VITE_API_MODE=live' > .env
echo 'VITE_CAFE_LEGAL_NAME="DrinkUp Cafe"' >> .env
npm run build
cp -r dist/. /var/www/timemanager/
exit
```

`exit` returns you to your own user.

## 7. Run the API as a service

```bash
sudo nano /etc/systemd/system/timemanager.service
```

```ini
[Unit]
Description=timeManager API
After=network-online.target
Wants=network-online.target

[Service]
User=timemanager
WorkingDirectory=/opt/timemanager/app/api
Environment=NODE_ENV=production
ExecStart=/usr/bin/node dist/src/server.js
Restart=always
RestartSec=5
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/timemanager

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now timemanager
systemctl status timemanager
curl http://127.0.0.1:3000/api/health
```

Logs: `sudo journalctl -u timemanager -f`. Run only one copy of the API.

## 8. HTTPS with Caddy

```bash
sudo nano /etc/caddy/Caddyfile
```

Replace the contents with:

```
time.yourcafe.com {
    handle /api/* {
        reverse_proxy 127.0.0.1:3000
    }
    handle {
        root * /var/www/timemanager
        @fresh not path /assets/*
        header @fresh Cache-Control "no-cache"
        try_files {path} /index.html
        file_server
    }
}
```

```bash
sudo systemctl reload caddy
curl https://time.yourcafe.com/api/health
```

## 9. First-time setup in the app

1. Sign in at `https://time.yourcafe.com`.
2. Set **pay settings, daily rates and holidays**. Keep the holiday and rest day percents at 0.
3. Add staff and their PINs.
4. Create a pairing code. On the tablet open `https://time.yourcafe.com/kiosk`, pair it,
   then use Chrome's menu **> Add to Home screen / Install app**.
5. **Offline test:** turn Wi-Fi off, clock in and out, turn it on again, and check the
   timesheet and Punch issues.
6. **Co-owner (optional):** as the main owner, open **Owners > Add co-owner**. Enter their name, their email
   twice and your own password. You see a link and a 6-digit code, **only once**. Send the link, and tell
   them the code by phone, not in the same chat. They choose their own password. The link works once, for 72 hours.

## 10. Daily backup

```bash
sudo nano /etc/cron.daily/timemanager-backup
```

```bash
#!/bin/sh
set -e
umask 077
sqlite3 /var/lib/timemanager/prod.db ".backup '/var/backups/timemanager/prod-$(date +%F).db'"
```

```bash
sudo chmod 755 /etc/cron.daily/timemanager-backup
sudo /etc/cron.daily/timemanager-backup
sudo ls -lh /var/backups/timemanager
```

**Also copy backups off the server** (for example, download one each week). They
contain pay data and the tablet key, so keep them private. They are not deleted
automatically; check the disk now and then with `df -h`.

**From v1.5, backups also hold personal details:** home addresses, phone numbers and emergency contacts
of staff, and of people whose application is waiting. When you reject an application, the app erases that
person's details, and new backups do not have them. **Older backups still do**, until you replace or delete
them. This also counts for the copies on your own computer.

## 10a. Automatic copy to your own computer

Your computer downloads a copy **once per boot**, about an hour after you sign in. There is no
fixed time. It is **one way only**: the app always uses the database on the
server, and changes made to the copy are never sent back. Waking from sleep does not count as a boot. Turn on disk encryption (FileVault or BitLocker), as it holds pay data.

### On the server (as `ubuntu`)

Make a user that only hands out the backup:

```bash
sudo adduser --disabled-password --gecos "" tmbackup
sudo chmod 700 /home/tmbackup
```

Make a fresh copy every hour. Run `sudo nano /etc/cron.hourly/timemanager-latest` and add:

```bash
#!/bin/sh
set -e
umask 077
f=/var/backups/timemanager/latest.db
sqlite3 /var/lib/timemanager/prod.db ".backup '$f'"
install -o tmbackup -g tmbackup -m 600 "$f" /home/tmbackup/latest.db
```

```bash
sudo chmod 755 /etc/cron.hourly/timemanager-latest
sudo /etc/cron.hourly/timemanager-latest
```

### On your computer: make a key

```bash
ssh-keygen -t ed25519 -f ~/.ssh/timemanager_backup -N ""
cat ~/.ssh/timemanager_backup.pub
```

On Windows (Command Prompt), use `%USERPROFILE%\.ssh\timemanager_backup`, and `type` instead of `cat`.

### On the server: allow that key to do one thing

```bash
sudo install -d -o tmbackup -g tmbackup -m 700 /home/tmbackup/.ssh
sudo nano /home/tmbackup/.ssh/authorized_keys
```

Put this on **one line**, ending with the `.pub` text from your computer:

```
restrict,command="cat /home/tmbackup/latest.db" ssh-ed25519 AAAA... your-computer
```

```bash
sudo chown tmbackup:tmbackup /home/tmbackup/.ssh/authorized_keys
sudo chmod 600 /home/tmbackup/.ssh/authorized_keys
```

This key can only download that file. It cannot open a shell.

### On your computer: download once after it starts

**Mac or Linux.** Save as `~/timemanager-pull.sh`:

```sh
#!/bin/sh
set -eu
umask 077
d="$HOME/timemanager-backups"
mkdir -p "$d"
ssh -i "$HOME/.ssh/timemanager_backup" tmbackup@YOUR_SERVER_IP > "$d/download.tmp"
sqlite3 "$d/download.tmp" 'PRAGMA integrity_check;' | grep -qx ok
mv "$d/download.tmp" "$d/timemanager-$(date +%F).db"
```

Run `sh ~/timemanager-pull.sh` once by hand and answer `yes` to trust the server.

**On a Mac**, save this as `~/Library/LaunchAgents/com.timemanager.backup.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.timemanager.backup</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>-c</string><string>sleep 3600; /bin/sh "$HOME/timemanager-pull.sh"</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
```

Start it once with `launchctl load ~/Library/LaunchAgents/com.timemanager.backup.plist`. After that
it starts by itself each time you log in, waits one hour, and runs once. (The command above also
starts that one-hour wait now.)

**On Linux**, install `sqlite3`, run `crontab -e` and add:

```
@reboot sleep 3600; /bin/sh "$HOME/timemanager-pull.sh"
```

**Windows.** Save as `%USERPROFILE%\timemanager-pull.cmd`:

```bat
@echo off
set D=%USERPROFILE%\timemanager-backups
if not exist "%D%" mkdir "%D%"
ssh -i "%USERPROFILE%\.ssh\timemanager_backup" tmbackup@YOUR_SERVER_IP > "%D%\download.tmp" || exit /b 1
findstr /m /c:"SQLite format 3" "%D%\download.tmp" >nul || exit /b 1
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd"') do set T=%%i
move /y "%D%\download.tmp" "%D%\timemanager-%T%.db"
```

Run it once by hand and answer `yes`. Then open Command Prompt **as administrator** and run:

```bat
schtasks /Create /SC ONLOGON /DELAY 0060:00 /TN timeManagerBackup /TR "\"%USERPROFILE%\timemanager-pull.cmd\""
```

It runs once, one hour after you sign in. On a laptop, open **Task Scheduler**, the task's
**Properties > Conditions**, and untick "Start the task only if the computer is on AC power".

Each day with a boot keeps one file. If a download fails (for example, no internet), it tries again only
at the next boot, so check the folder once a week for a recent file.

### Restoring from your copy

**This replaces the live database. Anything recorded after that copy is lost.** On your computer:

```bash
scp timemanager-backups/timemanager-YYYY-MM-DD.db ubuntu@YOUR_SERVER_IP:restore.db
```

On the server. The current database is moved aside, not deleted:

```bash
sudo systemctl stop timemanager
sudo sh -c 'd=/var/backups/timemanager/before-restore-$(date +%F-%H%M); mkdir "$d" && mv /var/lib/timemanager/prod.db* "$d"/'
sudo install -o timemanager -g timemanager -m 640 /home/ubuntu/restore.db /var/lib/timemanager/prod.db
sudo systemctl start timemanager
```

## 10b. Forgotten owner password

On the server, as `ubuntu`:

```bash
sudo -iu timemanager
cd ~/app/api
npm run reset-owner-password
exit
sudo systemctl restart timemanager
```

It asks for the owner's email and the new password. The restart is needed to lift the login block after too
many wrong passwords. Owners who still know their password change it
in the app under **Change password**.

## 10c. Changing the main owner

Use this only if the main owner leaves or can no longer use the account (v1.5 and later). The new main
owner must already have an active owner account. **Whoever controls the server can use these
commands**, so keep server access to people you trust.

```bash
sudo -iu timemanager
cd ~/app/api
npm run show-main-owner
npm run set-main-owner
exit
```

Type the new main owner's email, then `yes`. It works at once, without a restart. The previous main
owner becomes a co-owner, whom the new one can remove. It is not recorded in the app's owner history.

## 11. Telegram alerts (optional)

Create a new bot with **@BotFather**, and have each owner send it a message. Add
`TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_IDS` to `/opt/timemanager/app/api/.env`
(`api/README.md` explains how to find the IDs), then:

```bash
sudo systemctl restart timemanager
```

## Updating to a new release

**Going from v1.4.0 to v1.5.0?** Use [Updating to v1.5](#updating-to-v15) instead.

First check that the tablet shows **nothing unsynced**. Replace `v1.2.0` with the new tag.

```bash
sudo /etc/cron.daily/timemanager-backup
sudo systemctl stop timemanager
sudo -iu timemanager
cd ~/app && git fetch --tags && git checkout v1.2.0
cd api && npm ci && npx prisma generate && npm run db:deploy && npm run build
cd ../web && npm ci && npm run build && cp -r dist/. /var/www/timemanager/
exit
sudo systemctl start timemanager
curl https://time.yourcafe.com/api/health
```

The daily backup keeps one file per day, so this run replaces today's earlier one.

## Updating to v1.5

For going from v1.4.0 to v1.5.0. Do the steps in order, on the server, as your own user (`ubuntu`).
Run one block at a time and wait until it is done. **If you see an error, stop and do not go on.** To go
back, use [Rolling back from v1.5](#rolling-back-from-v15). If you are the app user (after step 3), type `exit` first.

Before you start:

- The offline test on the real tablet has passed on a **practice copy** (v1.4.0, then updated to v1.5.0
  while a punch was still unsent). Never use the live app for this test.
- The tag `v1.5.0` exists on GitHub.
- The cafe is closed, and the tablet shows **Unsynced punches: 0**.

### 1. Make a backup and check it

```bash
sudo /etc/cron.daily/timemanager-backup
sudo sh -c 'cp -p "/var/backups/timemanager/prod-$(date +%F).db" /var/backups/timemanager/before-v1.5.0.db'
sudo ls -lh /var/backups/timemanager/before-v1.5.0.db
sudo sqlite3 /var/backups/timemanager/before-v1.5.0.db 'PRAGMA integrity_check;'
```

You must see the file with today's date and a size that is not 0, and then `ok`. If not, stop here. The
app is still running and nothing has changed. The daily backup does not replace this file.

### 2. Stop the app

```bash
sudo systemctl stop timemanager
```

### 3. Get the new code

```bash
sudo -iu timemanager
```

You are now the app user, until the `exit` in step 8.

```bash
cd ~/app && git fetch --tags && git checkout v1.5.0
```

```bash
cd ~/app/api && npm ci && npx prisma generate && npm run build
```

Do not run `npm run db:deploy` yet.

### 4. Set the cafe name and build the screens

New employees see this name in the privacy text. It must be set **before** the build.

```bash
cd ~/app/web
echo 'VITE_CAFE_LEGAL_NAME="DrinkUp Cafe"' >> .env
cat .env
```

You must see these two lines. If the name is there twice, or something is wrong, fix it with `nano .env`.

```
VITE_API_MODE=live
VITE_CAFE_LEGAL_NAME="DrinkUp Cafe"
```

```bash
cd ~/app/web && npm ci && npm run build
```

### 5. See who will be the main owner, then STOP

Only the main owner can add, remove and restore co-owners. The update picks the owner account that was made first.

```bash
cd ~/app/api && npm run show-main-owner
```

This only reads. It shows a line like this:

```
After the update, the main owner will be: Liza Cruz <liza@yourcafe.com>
```

**STOP. Read the name and the email.** Nothing asks you to confirm, so check it yourself.

- **Right person:** go on, and skip step 7.
- **Wrong person, or it says "switched off":** write down the email of the right owner. Go on, and do step 7.
  Do not run `set-main-owner` now: it cannot work before step 6.
- **No owner, an error, or you are not sure:** do not go on. The database has not changed yet, but the app
  is still stopped: type `exit`, then follow [Rolling back from v1.5](#rolling-back-from-v15).

### 6. Update the database and the screens

This only adds to the database. Accounts, passwords, PINs and punches stay.

```bash
cd ~/app/api && npm run db:deploy
```

It must say that all migrations have been successfully applied. (Updating a second time, after going back,
it says `No pending migrations to apply.`, which is also fine.) Then:

```bash
cp -r ~/app/web/dist/. /var/www/timemanager/
```

### 7. Only if step 5 showed the wrong person

```bash
cd ~/app/api && npm run set-main-owner
```

Type the email of the right owner, then `yes`. Check the result:

```bash
npm run show-main-owner
```

### 8. Start the app

```bash
exit
```

```bash
sudo systemctl start timemanager
```

### 9. Check

```bash
systemctl status timemanager
curl https://time.yourcafe.com/api/health
```

The first must say `active (running)`; press `q` to leave it. The second must answer without an error. Then:

1. Sign in as the main owner. **Owners** shows the right person as main owner.
2. **Staff**, **Timesheet** and **Payroll** show your people and hours as before.
3. On the tablet, close the app and open it again. **Never clear its browser data.** It must still be paired.
4. Have someone clock in and out on the tablet, and check the timesheet.
5. In **New employees**, make a link and open it. The privacy text says **DrinkUp Cafe**, not "This cafe".
   Do not fill in the form. Cancel the link.

From now on, backups hold home addresses, phone numbers and emergency contacts. Keep every copy
private (see [step 10](#10-daily-backup)).

### Rolling back from v1.5

Use this if the app does not work after the update, or if you stopped partway. Start as your own user
(`ubuntu`): if you are the app user, type `exit` first. **Keep the current database**: v1.4.0 can use it. Do
not put the backup back, because that loses every punch made since.

If v1.5 still works, first check that the tablet shows **Unsynced punches: 0**, and decide the waiting applications.

```bash
sudo systemctl stop timemanager
sudo sh -c 'umask 077; sqlite3 /var/lib/timemanager/prod.db ".backup /var/backups/timemanager/before-rollback-$(date +%F-%H%M).db"'
sudo -iu timemanager
```

Do **not** run `npm run db:deploy` or the seed here.

```bash
cd ~/app && git checkout v1.4.0
```

```bash
cd ~/app/api && npm ci && npx prisma generate && npm run build
```

```bash
cd ~/app/web && npm ci && npm run build && cp -r dist/. /var/www/timemanager/
```

```bash
exit
```

```bash
sudo systemctl start timemanager
curl https://time.yourcafe.com/api/health
```

On the tablet, close the app and open it again. Never clear its browser data.

While you are on v1.4.0:

- Co-owner invitations, employee links and applications do not work. These people cannot log in.
- A removed co-owner still has no access, but **any owner can switch any other owner on or off**, also the main owner.
- Personal details are kept, but not shown.

To go to v1.5 again, do the steps of this section again. In step 1, use `before-v1.5.0-again.db` so that the
first backup is kept. In step 4, do not add the cafe name a second time. In step 5 the line begins
`The main owner is:`.

## Rolling back

From v1.5.0 to v1.4.0, use [Rolling back from v1.5](#rolling-back-from-v15).

Same steps as updating, but check out the older tag and **skip `npm run db:deploy`**.
Keep the current database. Read the release's rollback notes in `CHANGELOG.md` first.
Restoring an old database loses every punch recorded since that backup.

## If something is wrong

| Problem | Check |
|---------|-------|
| Service keeps restarting | `sudo journalctl -u timemanager -n 50` (usually `.env`) |
| No HTTPS certificate | The domain's A record, ports 80 and 443, `sudo journalctl -u caddy -n 50` |
| "Cannot reach the server" | `systemctl status timemanager` |
| Old screens after an update | Close the app on the tablet and open it again. **Never clear its browser data** while punches are unsynced |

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

- **Use a server that the AI agents do not work on.** Production holds real pay data.
- Ubuntu 24.04, and a user with `sudo`.
- A domain or subdomain (below: `time.yourcafe.com`) with an **A record** pointing to the VPS IP.
- A release you have tested and tagged (below: `v1.0.0`).

Replace `time.yourcafe.com` everywhere with your own.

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
git checkout v1.0.0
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

Use long passwords (a password manager helps): wrong login attempts are not limited.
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

**Co-owner:** run the seed again with their details (nothing is saved in your history):

```bash
read -p "Name: " N; read -p "Email: " E; read -sp "Password: " P; echo
SEED_OWNER_NAME="$N" SEED_OWNER_EMAIL="$E" SEED_OWNER_PASSWORD="$P" npm run seed
unset N E P
```

Then open `.env` again and delete the three `SEED_OWNER_*` lines.

Web screens:

```bash
cd ~/app/web
npm ci
echo 'VITE_API_MODE=live' > .env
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
curl http://localhost:3000/api/health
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
        reverse_proxy localhost:3000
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

## 11. Telegram alerts (optional)

Create a new bot with **@BotFather**, and have each owner send it a message. Add
`TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_IDS` to `/opt/timemanager/app/api/.env`
(`api/README.md` explains how to find the IDs), then:

```bash
sudo systemctl restart timemanager
```

## Updating to a new release

First check that the tablet shows **nothing unsynced**. Replace `v1.1.0` with the new tag.

```bash
sudo /etc/cron.daily/timemanager-backup
sudo systemctl stop timemanager
sudo -iu timemanager
cd ~/app && git fetch --tags && git checkout v1.1.0
cd api && npm ci && npx prisma generate && npm run db:deploy && npm run build
cd ../web && npm ci && npm run build && cp -r dist/. /var/www/timemanager/
exit
sudo systemctl start timemanager
curl https://time.yourcafe.com/api/health
```

The daily backup keeps one file per day, so this run replaces today's earlier one.

## Rolling back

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

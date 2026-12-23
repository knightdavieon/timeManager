# Running timeManager

Two ways to run it:

- **Part A:** on your own Mac or Windows PC, to try it out.
- **Part B:** on a VPS (rented Linux server), kept running with tmux.

The app has two parts that both need to be running:

| Part | Folder | What it is |
|------|--------|------------|
| API | `api/` | The server and database (SQLite, a single file) |
| Web | `web/` | The screens you open in a browser |

## Before you start

You need:

- **Git**
- **Node.js 24** (the version used to check this guide), from https://nodejs.org
- Access to the GitHub repository (it asks you to sign in, or use an SSH key)

Check with:

```bash
git --version
node -v
```

---

## Part A: Mac or Windows PC

On Mac use **Terminal**. On Windows use **Command Prompt** (PowerShell may block `npm`).

### A1. Get the code

```bash
git clone https://github.com/knightdavieon/timeManager.git
cd timeManager
```

### Quick demo (no server, no database)

Fake data inside the browser. Good for looking at the screens.

```bash
cd web
npm ci
npm run dev
```

Open http://localhost:5173. Demo logins are shown on the login page.
If you made a `web/.env` earlier with `live` in it, change it back to `mock`.

### A2. Set up the API (first time only)

```bash
cd api
npm ci
npx prisma generate
```

Create the settings file:

- Mac: `cp .env.example .env`
- Windows: `copy .env.example .env`

Make a secret key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Open `api/.env` in a text editor and set:

- `JWT_SECRET` to the key you just made
- `SEED_OWNER_NAME`, `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD` to your own owner login (password at least 8 characters)

Then create the database and your owner account:

```bash
npm run db:deploy
npm run seed
```

### A3. Set up the web (first time only)

In a **second** terminal window, from the `timeManager` folder:

```bash
cd web
npm ci
```

- Mac: `cp .env.example .env`
- Windows: `copy .env.example .env`

Open `web/.env` and change `VITE_API_MODE=mock` to `VITE_API_MODE=live`.

### A4. Run it

Terminal 1:

```bash
cd api
npm run dev
```

Terminal 2:

```bash
cd web
npm run dev
```

Open http://localhost:5173 and sign in with your owner login.
The kiosk (shared tablet screen) is at http://localhost:5173/kiosk.

Press `Ctrl+C` in each terminal to stop.

**To use a phone or tablet on the same Wi-Fi:** start the web with `npm run dev -- --host`
and open the `Network:` address it prints. Only do this on a network you trust.

---

## Part B: VPS with tmux

These steps are for Ubuntu or Debian.

**Read this first**

- The API listens on **all** network interfaces on port 3000. Make sure your provider's
  firewall blocks ports 3000 and 4173 from the internet.
- Steps B1 to B5 give **private access** (only you, through SSH). Staff phones and the cafe
  tablet need B7, which adds a domain name and HTTPS.
- Run only **one** copy of the API.

### B1. Install the tools (once)

```bash
sudo apt update
sudo apt install -y git tmux curl
```

Install Node 24 with nvm. Follow the install command at
https://github.com/nvm-sh/nvm#installing-and-updating, log out and back in, then:

```bash
nvm install 24
node -v
```

### B2. Get the code

```bash
cd ~
git clone https://github.com/knightdavieon/timeManager.git
cd timeManager
```

For a private repository, add a **read-only deploy key** in GitHub
(repository Settings, then Deploy keys) and clone with the SSH address:
`git@github.com:knightdavieon/timeManager.git`.

### B3. Set up (once)

API:

```bash
cd ~/timeManager/api
npm ci
npx prisma generate
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
nano .env
```

In `.env` set `JWT_SECRET` (the key printed above) and your three `SEED_OWNER_*` values.
You may change `DATABASE_URL` to `"file:./prod.db"`; the file is created in `api/prisma/`.

```bash
npm run db:deploy
npm run seed
npm run build
```

Web:

```bash
cd ~/timeManager/web
npm ci
cp .env.example .env
nano .env          # set VITE_API_MODE=live
npm run build
```

The web settings are baked in when you build. If you change `web/.env`, build again.

### B4. Start it in tmux

tmux keeps programs running after you disconnect.

```bash
tmux new-session -d -s timemanager -n api -c ~/timeManager/api
tmux send-keys -t timemanager:api 'npm start' Enter

tmux new-window -t timemanager -n web -c ~/timeManager/web
tmux send-keys -t timemanager:web 'npm run preview -- --port 4173 --strictPort' Enter
```

Check that both work:

```bash
curl http://localhost:3000/api/health
curl http://localhost:4173/api/health
```

Useful tmux keys and commands:

| Action | Command |
|--------|---------|
| Look at the running app | `tmux attach -t timemanager` |
| Switch between api and web | `Ctrl+b` then `n` |
| Leave it running and exit the view | `Ctrl+b` then `d` |
| Stop everything | `tmux kill-session -t timemanager` |

### B5. Open it from your computer

On your Mac or PC (not on the VPS):

```bash
ssh -L 4173:localhost:4173 YOUR_USER@YOUR_VPS_IP
```

Keep that window open and go to http://localhost:4173.

### B6. After a VPS restart

tmux does not restart by itself. Log in and run the commands in **B4** again.

### B7. Public access for staff (domain + HTTPS)

This changes the server and opens it to the internet. Do it only when you are ready.

1. Point a domain (for example `time.yourcafe.com`) at the VPS IP address.
2. Allow ports 22, 80 and 443 only. Keep 3000 and 4173 closed.
3. Install Caddy: https://caddyserver.com/docs/install. It handles HTTPS certificates.
4. Copy the built web files where Caddy can read them:

   ```bash
   sudo mkdir -p /var/www/timemanager
   sudo cp -r ~/timeManager/web/dist/. /var/www/timemanager/
   ```

5. Put this in `/etc/caddy/Caddyfile` (use your own domain):

   ```
   time.yourcafe.com {
       handle /api/* {
           reverse_proxy localhost:3000
       }
       handle {
           root * /var/www/timemanager
           try_files {path} /index.html
           file_server
       }
   }
   ```

6. Run `sudo systemctl reload caddy`.

With Caddy serving the screens, the tmux `web` window is no longer needed. Keep the `api` window.

---

## Updating to a new version

Back up the database first (see below). Then, on the VPS:

```bash
tmux kill-session -t timemanager
cd ~/timeManager
git pull --ff-only

cd api && npm ci && npx prisma generate && npm run db:deploy && npm run build
cd ../web && npm ci && npm run build
```

Start it again with **B4**. If you use Caddy, repeat the `sudo cp` line in B7.

On a Mac or PC: stop both terminals, `git pull --ff-only`, run `npm ci` in both folders,
then `npx prisma generate` and `npm run db:deploy` in `api`, and start again.

## Backing up the database

All data, including the logo, is in one file in `api/prisma/` (`dev.db` or `prod.db`,
whichever `DATABASE_URL` names). Stop the app first, then copy it:

```bash
tmux kill-session -t timemanager
mkdir -p ~/backups
cp ~/timeManager/api/prisma/prod.db ~/backups/timemanager-$(date +%F).db
```

Use `dev.db` if you did not change `DATABASE_URL`. Start again with **B4**,
and keep a copy of the backup somewhere other than the VPS.

## If something goes wrong

| Problem | Fix |
|---------|-----|
| `JWT_SECRET is missing`, `too short` or `placeholder` | Set a long key in `api/.env` |
| "Cannot reach the server" in the browser | The API is not running; check the `api` window |
| `EADDRINUSE` or "Port is already in use" | Something is already using that port; stop the old copy |
| Login shows demo accounts | `web/.env` is still `mock`. Set `live`, then restart (or rebuild on the VPS) |
| Errors about Prisma client | Run `npx prisma generate` in `api` |

Never share or commit your `.env` files.

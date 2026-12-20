# Deploy on a Hostinger VPS

This guide puts the platform online at your own address with HTTPS, for example `https://leaders.yourdomain.com`. It takes about 30 minutes: one command does most of the work.

**You need:**

- A Hostinger **VPS** plan (Web or Cloud hosting plans cannot run PostgreSQL). 2 CPU cores and 4 GB of memory or more is a good start.
- A domain or subdomain you control.
- The file `bank-leadership-platform.zip`.

---

## 1. Prepare the VPS

1. In Hostinger hPanel, open **VPS**, choose your server, and install the operating system template **Ubuntu 24.04 with Docker** (it already has Docker). If you keep plain Ubuntu, install Docker in step 3.
2. Note the server's **IP address** and **root password** (or add your SSH key).

## 2. Point your domain to the server

In your domain's DNS settings add an **A record**:

| Type | Name | Points to |
| --- | --- | --- |
| A | `leaders` (or `@` for the main domain) | your VPS IP address |

DNS can take a few minutes to an hour. HTTPS starts working once it has spread.

## 3. Open a terminal on the server

Use **Browser terminal** in hPanel, or from your computer: `ssh root@YOUR_VPS_IP`

If Docker is not installed yet:

```bash
curl -fsSL https://get.docker.com | sh
```

Check: `docker compose version` prints a version.

## 4. Upload and unpack the project

From your computer (in the folder that holds the zip):

```bash
scp bank-leadership-platform.zip root@YOUR_VPS_IP:/opt/
```

Then on the server:

```bash
apt-get update && apt-get install -y unzip
cd /opt && unzip bank-leadership-platform.zip -d blp && cd /opt/blp
```

(You can also upload the zip with hPanel's file manager, or `git clone` it if you put it in a private GitHub repository.)

## 5. Run the installer

```bash
cd /opt/blp && sudo bash deploy/install.sh
```

It asks three things: your **domain** (for example `leaders.yourbank.com`), your **Super Admin email**, and a **Super Admin password** (10 or more characters with letters and a number). Then, by itself, it:

1. checks the server (CPU, memory, disk; adds swap on small servers),
2. installs Docker if it is missing,
3. makes every secret with `openssl` and saves them in `.env` (readable by root only),
4. checks that your domain points to this server and opens ports 80 and 443 if the firewall is on,
5. builds and starts the database, the app and HTTPS (first time 5 to 10 minutes),
6. creates the Super Admin account,
7. checks everything from the internet (`deploy/smoke.sh`) and adds a daily backup at 02:00.

At the end it prints the address to open. Every check should say **PASS**. If only the HTTPS lines fail, the domain is not pointing to the server yet (step 2): wait a while, then run `sh deploy/smoke.sh` again.

**Keep a copy of `.env`** somewhere safe besides the server (for example the bank's password manager). Without its `SECRETS_KEY`, saved SMS, Telegram, AI and mail connections cannot be read after a restore.

To load the **Demo Bank** for training (one user per role, password `Welcome2026`):

```bash
docker compose exec api node dist/cli/seed.js --demo
```

<details>
<summary>Doing it by hand instead (optional)</summary>

### Fill in your settings

```bash
cp .env.example .env
openssl rand -hex 24    # copy the result into POSTGRES_ADMIN_PASSWORD
openssl rand -hex 24    # copy the result into APP_DB_PASSWORD
openssl rand -hex 32    # copy the result into JWT_ACCESS_SECRET
openssl rand -hex 32    # copy the result into SECRETS_KEY
nano .env
```

Set `DOMAIN`, the four secrets, and your own `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`. Save with Ctrl+O, Enter, then exit with Ctrl+X.

### Start everything

```bash
docker compose up -d --build
```

The first build takes 5 to 10 minutes. Then check that all three services are running:

```bash
docker compose ps
```

You should see `db`, `api` and `caddy` with status `running` or `healthy`.

### Create the Super Admin account

```bash
docker compose exec api node dist/cli/seed.js
```

It prints `Super Admin ready: you@example.com`.

To also load the **Demo Bank** for training (one user per role, password `Welcome2026`):

```bash
docker compose exec api node dist/cli/seed.js --demo
```

</details>

## 6. Open the platform

On your phone or computer go to `https://leaders.yourdomain.com` and sign in with the Super Admin email and password.

**First real setup:**

1. **Super Admin**: tap **Add bank**, enter the bank name (for example Awash Bank), a short name (AWASH) and the first Bank Admin's name and email. Copy the temporary password and give it to the Bank Admin privately.
2. **Super Admin**: open the bank, upload its logo, set its colors and its role names.
3. **Bank Admin**: sign in, choose a new password, then in **Structure** add the region, its areas and branches. In **Users**, add the director, area managers and branch staff. Each person gets a temporary password to change at first sign-in.

On a phone, use the browser menu **Add to Home Screen** to open the platform like an app.

---

## 7. Check it and start the pilot

```bash
sh deploy/smoke.sh
```

Every line must say PASS. Run it again after every update. Then:

1. Super Admin: create the bank (name, logo, colours) and its Bank Admin.
2. Bank Admin, in the app: Settings > Import branches and people. Download the Excel template, fill in the structure (with branch codes) and the pilot people, upload it, check the preview, import.
3. Download the welcome list, hand each temporary password over privately, then delete the list in the app.
4. Settings > Go-live checklist: everything under "Needed to start" must be green.
5. During the pilot: Settings > Who uses the app, and Settings > Feedback from users. Users send feedback from their own Settings.

`/api/health` also answers monitoring services (for example UptimeRobot): it reports the database, the latest database change and failed background jobs.

## Everyday commands

Run these in `/opt/blp`.

| Task | Command |
| --- | --- |
| See if it is running | `docker compose ps` |
| Read the app log | `docker compose logs -f api` |
| Restart | `docker compose restart api` |
| Stop everything | `docker compose down` (your data stays) |
| Install an update | upload the new zip, unpack it over `/opt/blp` (your `.env` stays), then `sudo bash deploy/install.sh`: it backs up the database first, rebuilds and checks |

Database changes in updates are applied automatically when the app starts.

**Updating to version 1.5 (Phase 5):** add a `SECRETS_KEY` line to `.env` first (`openssl rand -hex 32`). If you skip it, the app derives the key from `JWT_ACCESS_SECRET`; it still works, but then never change `JWT_ACCESS_SECRET`, or saved SMS, Telegram and mailbox connections stop working.

## Connecting SMS, Telegram and email

- **SMS**: Bank Admin > Settings > SMS and Telegram. Start in *Test mode* (nothing is really sent) to try broadcasts. Then choose *Africa's Talking* or *Other gateway* (any SMS provider with a web address, for example an Ethio Telecom bulk SMS aggregator) and press *Test*.
- **Telegram**: create a bot with @BotFather and paste its token on the same screen. Receiving group messages needs the HTTPS domain from step 2 (Caddy provides it). Leaders then connect groups from Messages > Connect a Telegram group.
- **Email** is switched off for every bank until the Super Admin switches it on (Banks > the bank > Modules), after the bank's IT agrees to mail access over IMAP and SMTP. Each user then connects their own mailbox in Messages > Email. For Outlook / Microsoft 365, the bank's IT can register the app once so people *Sign in with Microsoft* instead of typing a mailbox password: step-by-step for IT in [EMAIL-MICROSOFT.md](EMAIL-MICROSOFT.md).
- **AI assistant**: off until the Bank Admin connects it in Settings > SMS and Telegram > AI assistant. Choose *Test mode* first (nothing leaves the server; the answer shows what would be sent, with names hidden). Then choose ChatGPT, Gemini or Claude and paste an API key from that provider. Agree the provider with the bank's IT and risk teams first: the drafts and email text are sent to that company, with names of people and customers, email addresses and phone numbers replaced by placeholders. Staff records are never sent. The Bank Admin sets which features are on and a daily limit per person, and sees use per person (counts only, never the text).
- **Phone alerts (push)**: need the Android app (see [ANDROID.md](ANDROID.md)). Nothing to set on the server unless you turned on Expo's enhanced push security; then put the token in `EXPO_ACCESS_TOKEN` in `.env` and run `docker compose up -d` again.
- Background deliveries (SMS, Telegram, phone alerts) run inside the app and retry automatically for about 15 minutes if a provider is down. Appointment reminders are checked every minute; the morning summary goes out between 07:30 and 10:00 bank time.

## Backups

Run a backup now:

```bash
./deploy/backup.sh
```

Make it run every night at 2:00:

```bash
(crontab -l 2>/dev/null; echo "0 2 * * * /opt/blp/deploy/backup.sh >> /opt/blp/backups/backup.log 2>&1") | crontab -
```

Backups are kept 30 days in `/opt/blp/backups`. Copy them off the server from time to time (for example with `scp` to your computer). Hostinger's VPS snapshots are a good second layer.

**Restore a database backup** (replace the file name):

```bash
docker compose exec -T db pg_restore -U postgres -d blp --clean --if-exists < backups/blp-2026-12-15.dump
```

## Firewall

Only ports 22 (SSH), 80 and 443 need to be open. In hPanel, open the VPS **Firewall** and allow those three. The database is not reachable from outside the server.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| The address does not open | Check the A record points to the VPS IP; wait for DNS; run `docker compose logs caddy` |
| "Not secure" warning | Caddy gets the certificate once DNS works. Restart it: `docker compose restart caddy` |
| `api` keeps restarting | `docker compose logs api` shows the reason. Most often a missing or wrong value in `.env` |
| Forgot the Super Admin password | Put a new `SUPER_ADMIN_PASSWORD` in `.env`, run `docker compose up -d`, then `docker compose exec api node dist/cli/seed.js --reset-super-admin` |

## Security notes

- The app connects to PostgreSQL with a limited user (`blp_app`), so row-level security keeps every bank's data separate. The app refuses to start in production if that protection would be bypassed.
- Keep `.env` private: it holds the database passwords, the token signing key and the key that encrypts saved connection secrets.
- SMS keys, the Telegram token and mailbox passwords are stored encrypted (AES-256-GCM) and are never sent back to the app.
- Email stays switched off until the Super Admin switches it on for a bank, after the bank's IT approves it. Only the mailbox owner can read their mail; assistants can only write drafts for the person they assist.
- VIPs receive SMS only after their consent is recorded; an opt-out stops every message, even one already queued.

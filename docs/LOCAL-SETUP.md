# Run it on your own PC first

This runs the whole platform on your computer: the **database** (PostgreSQL), the **backend** (Node.js API on port 4000) and the **frontend** (the app, in your browser on port 8081, or on your phone). Nothing is sent to the internet. It takes about 20 minutes the first time.

## 1. Install two programs (once)

| Program | Where | Notes |
| --- | --- | --- |
| **Node.js 22 LTS** | https://nodejs.org | Choose "LTS". Keep the default options. |
| **PostgreSQL 16** | Windows: https://www.postgresql.org/download/windows/ (the EDB installer) · Mac: `brew install postgresql@16 && brew services start postgresql@16` · Ubuntu: `sudo apt install postgresql` | On Windows, **write down the password** you choose for the `postgres` user. Keep port 5432. You can skip Stack Builder. |

Check in a new terminal (Windows: **PowerShell**; Mac: **Terminal**):

```
node -v
```

It should show `v22` or newer.

## 2. Unpack the project

Unzip `bank-leadership-platform.zip`, for example to:

- Windows: `C:\blp`
- Mac/Linux: `~/blp`

Open the terminal **in that folder**:

```
cd C:\blp        # Windows
cd ~/blp         # Mac / Linux
```

## 3. Set everything up with one command

**Windows (PowerShell):**

```
powershell -ExecutionPolicy Bypass -File scripts\setup-local.ps1 -Demo
```

**Mac / Linux:**

```
bash scripts/setup-local.sh --demo
```

It asks for the `postgres` password (Windows), then by itself:

1. creates the database user `blp` and the databases `blp` and `blp_test` (`database/local-init.sql`),
2. writes `backend/.env` with new random secrets, and `frontend/.env`,
3. installs all packages (`npm install`, a few minutes),
4. creates the tables (`npm run db:migrate`) and the Super Admin (`npm run db:seed`),
5. with `-Demo` / `--demo`, loads the **Demo Bank** (one user for every role).

Leave out `-Demo` / `--demo` for an empty platform.

## 4. Start it (two terminals)

**Terminal 1, the backend:**

```
npm run dev
```

Wait for `API listening on port 4000`. Check it in the browser: http://localhost:4000/api/health should show `"ok":true`.

**Terminal 2, the frontend:**

```
npm run dev:frontend
```

When it says *Waiting on http://localhost:8081*, press **w** to open the app in your browser (the first time takes about a minute).

## 5. Sign in

| Who | Email | Password |
| --- | --- | --- |
| Super Admin | `super@platform.local` | `SuperAdmin2026` |
| Regional Director (Demo Bank) | `regional.director@demo.bank` | `Welcome2026` |
| Area Manager, Branch Manager, Bank Admin… | `area.manager@demo.bank`, `branch.manager@demo.bank`, `bank.admin@demo.bank` … | `Welcome2026` |

Change the Super Admin email and password in `backend/.env` (`SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`) before you run `npm run db:seed`, if you want your own.

## 6. On your phone (optional)

1. Install **Expo Go** from the Play Store.
2. Find your PC's address on the Wi-Fi: Windows `ipconfig` (IPv4 Address, for example `192.168.1.20`); Mac `ipconfig getifaddr en0`.
3. In `frontend/.env`, set `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000` (your address), and in `backend/.env` add it to `CORS_ORIGINS`.
4. Restart both terminals, then scan the QR code shown by `npm run dev:frontend` with Expo Go. The phone and the PC must be on the same Wi-Fi. If Windows asks, allow Node.js through the firewall for private networks.

Phone alerts (push) need the real Android app: see [ANDROID.md](ANDROID.md).

## Everyday commands

Run these in the project folder.

| What | Command |
| --- | --- |
| Start the backend (reloads on every save) | `npm run dev` |
| Start the frontend | `npm run dev:frontend` |
| Run all backend tests (81) | `npm test` |
| Check types and translations | `npm run check` |
| Format the code | `npm run format` |
| Create new tables after an update | `npm run db:migrate` |
| Load the Demo Bank again | `npm run db:demo` |
| Production build (backend bundle + web app) | `npm run build` |

Tests use the separate `blp_test` database, so they never touch your data. The email tests also need a small test mail server (`deploy/test-mail/start.sh`, Linux only); without it, they are skipped and all other tests run.

## If something goes wrong

| Message | Fix |
| --- | --- |
| `node` is not recognised | Close and reopen PowerShell after installing Node.js. |
| *running scripts is disabled on this system* | Use the exact command in step 3 (it includes `-ExecutionPolicy Bypass`). |
| *password authentication failed for user "postgres"* | The PostgreSQL password from the installer is different. Run step 3 again and type the right one. |
| *connection refused* on port 5432 | PostgreSQL is not running. Windows: open **Services**, start `postgresql-x64-16`. Mac: `brew services start postgresql@16`. |
| *port 4000 / 8081 is already in use* | Another copy is running. Close the other terminal, or restart the PC. |
| The app opens but says *No connection* | The backend (terminal 1) is not running, or `frontend/.env` has the wrong address. |
| *The database user is a superuser…* | `backend/.env` must use `postgres://blp:blp@localhost:5432/blp`, not the `postgres` user. This keeps each bank's data separate, as on the server. |

## When it works: put it on the server

Follow [DEPLOY.md](DEPLOY.md): one command (`sudo bash deploy/install.sh`) on the Hostinger VPS.

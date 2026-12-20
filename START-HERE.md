# Start here: test the Bank Leadership Platform on your PC (version 3.2)

## 1. Install once
- Node.js 22 (nodejs.org, LTS)
- PostgreSQL 16 (postgresql.org). Remember the password you choose for the "postgres" user.

## 2. Unzip
Unzip this file to a folder, for example `C:\blp`.

## 3. Set up (one command)
Open PowerShell in that folder and run:

    powershell -ExecutionPolicy Bypass -File scripts\setup-local.ps1 -Demo

It asks for your PostgreSQL password (type it on your PC only, never share it), installs everything, creates the database and loads a Demo Bank.

## 4. Start
Two PowerShell windows in the same folder:

    Window 1:  npm run dev                (backend, http://localhost:4000)
    Window 2:  npm run dev:frontend       then press w (opens in the browser)

## 5. Sign in
- Super Admin: super@platform.local / SuperAdmin2026 (change it after the first sign-in)
- Demo Bank (password Welcome2026): regional.director@demo.bank, area.manager@demo.bank, branch.manager@demo.bank, branch.officer@demo.bank, bank.admin@demo.bank, reception@demo.bank

Inside the app: More → Insights → User guide shows how every screen works, with pictures.

## If something stops
Copy the red error lines and send them to me. Do not send passwords.

More detail: docs/LOCAL-SETUP.md, README.md and the docs folder.

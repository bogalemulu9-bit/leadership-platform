Help me put a new version on the server.

Server: Hostinger VPS, Ubuntu, project in `/opt/blp`, installed with `deploy/install.sh` (see `docs/DEPLOY.md`).
New version: [zip name / what changed]

Walk me through, one step at a time, waiting for my output after each:
1. Check on my PC: `npm test` and `npm run check` pass.
2. Upload the zip and unpack it over `/opt/blp` (keep `.env`).
3. Run `sudo bash deploy/install.sh` (it backs up first, rebuilds, migrates and runs the smoke test).
4. Read the output with me; if a check fails, explain why and what to do.
5. If needed, how to go back: `sh database/restore.sh backups/<file>.dump backups/<file>.tgz`.

I will paste command output only — never passwords or the `.env` file.

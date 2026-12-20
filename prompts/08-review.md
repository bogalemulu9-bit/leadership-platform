Review the project before the pilot goes live. Read the code, do not change it yet.

Check and report, most serious first:
1. Security: every bank table has row-level security; every route has the right sign-in, permission and module checks; private records stay private; secrets are never returned; no account numbers stored.
2. Correctness: controllers validate input with the schema; models do all database work in `withCtx`; errors give clear messages.
3. Data loss: offline changes, backups (`deploy/backup.sh`), restore (`database/restore.sh`).
4. The app: mandatory fields only where needed, Amharic present for all text, works on a small Android phone.
5. Tests: what important behaviour has no test.

For each finding: file and line, what can go wrong, and the fix you suggest.

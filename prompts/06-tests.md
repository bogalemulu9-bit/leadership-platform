Add tests for: **[feature or URL]**.

Use `backend/tests/` (vitest, real test database): copy the style of `tests/offline.test.ts` — `setup`, `newBank`, `newUnit`, `newUser`, `api()`, `bearer()`.

Cover:
- the normal case (create, read, change, delete),
- input that must be refused (missing required fields, account-number-like text),
- another bank cannot see it; a role without permission gets 403; private items stay private to their owner,
- notifications or jobs it should create (run `runJobsOnce`), with outside services faked through `http.fetch`.

Run `npm test` until everything passes. Do not weaken existing tests.

Change the database: **[for example "add a 'location' column to visits"]**.

Why: [reason]

Rules:
- Never edit an old migration. Add a new one: `backend/src/db/migrations/00NN_<what>.ts` with `up` and `down`, and register it in `backend/src/db/migrate.ts`.
- New bank tables: `bank_id uuid NOT NULL REFERENCES banks(id)`, then `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` and `CREATE POLICY tenant_isolation … USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id))` (see `0011_microsoft.ts`).
- Update the model, schema and view files that use the table, and the test expecting the latest migration name (`backend/tests/phase6.test.ts`).
- Run `npm run db:migrate`, `npm test`, then refresh `database/schema.sql`:
  `pg_dump --schema-only --no-owner --no-privileges -U blp -d blp > database/schema.sql`

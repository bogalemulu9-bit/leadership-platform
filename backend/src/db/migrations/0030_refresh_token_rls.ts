import type { Knex } from 'knex';

// Security: add bank_id to refresh_tokens for row-level security (refresh_tokens was the only
// sensitive table missing FORCE ROW LEVEL SECURITY). Also enables fast revocation of all sessions
// for a suspended bank: DELETE FROM refresh_tokens WHERE bank_id = ?.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS bank_id uuid REFERENCES banks(id);
    UPDATE refresh_tokens rt SET bank_id = (SELECT bank_id FROM users WHERE id = rt.user_id);
    CREATE INDEX IF NOT EXISTS refresh_tokens_bank ON refresh_tokens (bank_id);
    ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
    ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS tenant_isolation ON refresh_tokens;
    CREATE POLICY tenant_isolation ON refresh_tokens
      USING (
        current_setting('app.is_platform', true) = 'on'
        OR bank_id = nullif(current_setting('app.bank_id', true), '')::uuid
      );
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP POLICY IF EXISTS tenant_isolation ON refresh_tokens;
    ALTER TABLE refresh_tokens DISABLE ROW LEVEL SECURITY;
    ALTER TABLE refresh_tokens NO FORCE ROW LEVEL SECURITY;
    DROP INDEX IF EXISTS refresh_tokens_bank;
    ALTER TABLE refresh_tokens DROP COLUMN IF EXISTS bank_id;
  `);
}

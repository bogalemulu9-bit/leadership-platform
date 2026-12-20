import type { Knex } from 'knex';

// Microsoft 365 sign-in for mailboxes: the bank's app registration (an integration of kind 'microsoft')
// and short-lived sign-in attempts (state + PKCE verifier, ten minutes, used once).
export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE integrations DROP CONSTRAINT integrations_kind_check;
    ALTER TABLE integrations ADD CONSTRAINT integrations_kind_check CHECK (kind IN ('sms','telegram','ai','microsoft'));
    CREATE TABLE oauth_states (
      state      text PRIMARY KEY,
      bank_id    uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      verifier   text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
    ALTER TABLE oauth_states FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON oauth_states USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
  `);
}
export async function down(knex: Knex) {
  await knex.raw(`DROP TABLE oauth_states`);
}

import type { Knex } from 'knex';

// Changes made offline are sent again when the phone reconnects. Each carries a key chosen by the phone,
// so a change that already reached the server is not made twice. Keys are kept for two days.
export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE idempotency_keys (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key text NOT NULL,
      bank_id uuid REFERENCES banks(id) ON DELETE CASCADE,
      method text NOT NULL,
      path text NOT NULL,
      status int,
      body jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, key)
    );
    CREATE INDEX idempotency_keys_created ON idempotency_keys (created_at);
    ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
    ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON idempotency_keys USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
  `);
}
export async function down(knex: Knex) {
  await knex.raw(`DROP TABLE idempotency_keys`);
}

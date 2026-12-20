import type { Knex } from 'knex';

// Phase 6 (pilot): bulk onboarding imports and in-app feedback.
const TABLES = ['onboarding_imports', 'feedback'];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE onboarding_imports (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id          uuid NOT NULL REFERENCES banks(id),
      created_by       uuid NOT NULL REFERENCES users(id),
      file_name        text,
      status           text NOT NULL DEFAULT 'validated' CHECK (status IN ('validated','imported','discarded')),
      plan             jsonb NOT NULL DEFAULT '{}',
      result           jsonb,
      welcome_file_id  uuid REFERENCES files(id) ON DELETE SET NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      imported_at      timestamptz
    );

    CREATE TABLE feedback (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id),
      user_id      uuid NOT NULL REFERENCES users(id),
      kind         text NOT NULL CHECK (kind IN ('problem','idea','praise')),
      module_key   text,
      message      text NOT NULL,
      app_info     text,
      status       text NOT NULL DEFAULT 'new' CHECK (status IN ('new','planned','done','wont')),
      admin_note   text,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX feedback_bank ON feedback (bank_id, created_at DESC);
  `);
  for (const t of TABLES) {
    await knex.raw(`
      ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
    `);
  }
}

export async function down(knex: Knex) {
  await knex.raw(`DROP TABLE IF EXISTS feedback, onboarding_imports CASCADE;`);
}

import type { Knex } from 'knex';

// Push reminders and the AI assistant.
export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE appointments ADD COLUMN reminded_at timestamptz;
    ALTER TABLE user_settings ADD COLUMN last_summary_on date;
    ALTER TABLE device_tokens ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

    ALTER TABLE integrations DROP CONSTRAINT integrations_kind_check;
    ALTER TABLE integrations ADD CONSTRAINT integrations_kind_check CHECK (kind IN ('sms','telegram','ai'));

    -- One row per AI request: who, which feature, how big. Never the text itself.
    CREATE TABLE ai_requests (
      id             bigserial PRIMARY KEY,
      bank_id        uuid NOT NULL REFERENCES banks(id),
      user_id        uuid NOT NULL REFERENCES users(id),
      feature        text NOT NULL,
      provider       text NOT NULL,
      model          text,
      input_tokens   integer,
      output_tokens  integer,
      ok             boolean NOT NULL DEFAULT true,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ai_requests_user_day ON ai_requests (user_id, created_at);
    ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ai_requests FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON ai_requests USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS ai_requests;
    ALTER TABLE integrations DROP CONSTRAINT integrations_kind_check;
    ALTER TABLE integrations ADD CONSTRAINT integrations_kind_check CHECK (kind IN ('sms','telegram'));
    ALTER TABLE device_tokens DROP COLUMN created_at;
    ALTER TABLE user_settings DROP COLUMN last_summary_on;
    ALTER TABLE appointments DROP COLUMN reminded_at;
  `);
}

import type { Knex } from 'knex';

// Phase 12: any AI service (paid or free, cloud or on the organisation's own server), several per organisation
// in order of preference, and rules for which data the AI may read: per organisation, and per person.
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    CREATE TABLE ai_connections (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name        text NOT NULL,
      provider    text NOT NULL,
      config_enc  bytea NOT NULL,
      -- true: the AI runs on the organisation's own server or network, so data does not leave it.
      is_local    boolean NOT NULL DEFAULT false,
      priority    int NOT NULL DEFAULT 1,
      enabled     boolean NOT NULL DEFAULT true,
      status      text,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ai_connections_bank ON ai_connections (bank_id, priority);
    ALTER TABLE ai_connections ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ai_connections FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON ai_connections USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));

    -- What the AI may do and read in one organisation. data: area -> 'off' | 'local' | 'cloud'.
    CREATE TABLE ai_policy (
      bank_id      uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      enabled      boolean NOT NULL DEFAULT true,
      features     jsonb NOT NULL DEFAULT '{}',
      daily_limit  int NOT NULL DEFAULT 30,
      data         jsonb NOT NULL DEFAULT '{}',
      updated_at   timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE ai_policy ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ai_policy FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON ai_policy USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));

    -- Data areas each person has switched off for the AI (their own choice, on top of the organisation's).
    ALTER TABLE users ADD COLUMN ai_data_off text[] NOT NULL DEFAULT '{}';

    -- Move the one AI connection of Phase 7 here (the encrypted settings are copied as they are).
    INSERT INTO ai_connections (bank_id, name, provider, config_enc, is_local, priority, enabled)
      SELECT bank_id, CASE provider WHEN 'openai' THEN 'ChatGPT' WHEN 'gemini' THEN 'Gemini' WHEN 'anthropic' THEN 'Claude' ELSE 'Test mode' END,
             provider, config_enc, false, 1, true
      FROM integrations WHERE kind = 'ai';
    INSERT INTO ai_policy (bank_id, enabled, features, daily_limit)
      SELECT bank_id, enabled, coalesce(public->'features', '{}'), coalesce((public->>'dailyLimit')::int, 30)
      FROM integrations WHERE kind = 'ai';
    DELETE FROM integrations WHERE kind = 'ai';
  `);
}

export async function down(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO integrations (bank_id, kind, provider, config_enc, public, enabled)
      SELECT DISTINCT ON (c.bank_id) c.bank_id, 'ai', c.provider, c.config_enc,
             jsonb_build_object('features', p.features, 'dailyLimit', p.daily_limit), coalesce(p.enabled, true)
      FROM ai_connections c LEFT JOIN ai_policy p ON p.bank_id = c.bank_id
      WHERE c.provider IN ('test','openai','gemini','anthropic')
      ORDER BY c.bank_id, c.priority;
    ALTER TABLE users DROP COLUMN ai_data_off;
    DROP TABLE ai_policy;
    DROP TABLE ai_connections;
  `);
}

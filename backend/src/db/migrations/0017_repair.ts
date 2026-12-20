import type { Knex } from 'knex';

// Repairs databases that ran 0013, 0015 or 0016 before those migrations acted as the platform:
// row-level security hid the organisations, so these rows were not added. Safe to run on any database.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO role_labels (bank_id, role_key, label) SELECT id, 'reception', 'Reception' FROM banks ON CONFLICT DO NOTHING;
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'visitors', true FROM banks ON CONFLICT DO NOTHING;
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'people', true FROM banks ON CONFLICT DO NOTHING;

    INSERT INTO ai_connections (bank_id, name, provider, config_enc, is_local, priority, enabled)
      SELECT i.bank_id, CASE i.provider WHEN 'openai' THEN 'ChatGPT' WHEN 'gemini' THEN 'Gemini' WHEN 'anthropic' THEN 'Claude' ELSE 'Test mode' END,
             i.provider, i.config_enc, false, 1, true
      FROM integrations i
      WHERE i.kind = 'ai' AND NOT EXISTS (SELECT 1 FROM ai_connections c WHERE c.bank_id = i.bank_id);
    INSERT INTO ai_policy (bank_id, enabled, features, daily_limit)
      SELECT bank_id, enabled, coalesce(public->'features', '{}'), coalesce((public->>'dailyLimit')::int, 30)
      FROM integrations WHERE kind = 'ai'
      ON CONFLICT (bank_id) DO NOTHING;
    DELETE FROM integrations WHERE kind = 'ai';
  `);
}

export async function down() {
  // Nothing to undo: the rows belong to 0013, 0015 and 0016.
}

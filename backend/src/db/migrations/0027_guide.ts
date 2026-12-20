import type { Knex } from 'knex';

// Phase 23: the user guide. Pages with a screenshot and steps that show people how the system works.
// Every organisation starts with the standard guide; the Super Admin (or the organisation admin) adds, changes,
// deletes and reorders pages, replaces pictures, and chooses which positions see each page.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'guide', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE guide_pages (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      std_key     text,
      module_key  text,
      title       text NOT NULL,
      description text,
      steps       text[] NOT NULL DEFAULT '{}',
      image       text,
      role_keys   text[] NOT NULL DEFAULT '{}',
      active      boolean NOT NULL DEFAULT true,
      sort_order  int NOT NULL DEFAULT 0,
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX guide_pages_bank ON guide_pages (bank_id, sort_order);
    ALTER TABLE guide_pages ENABLE ROW LEVEL SECURITY;
    ALTER TABLE guide_pages FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON guide_pages USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));

    -- Organisations whose guide was set up once (so deleting every page does not bring the standard guide back).
    CREATE TABLE guide_state (
      bank_id   uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      seeded_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE guide_state ENABLE ROW LEVEL SECURITY;
    ALTER TABLE guide_state FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON guide_state USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`DROP TABLE guide_state, guide_pages; DELETE FROM bank_modules WHERE module_key = 'guide';`);
}

import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 18: the asset register. Equipment per office, who holds it, its condition and service dates, and its history.
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'assets', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE asset_settings (
      bank_id         uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      manage_by       text NOT NULL DEFAULT 'admin_and_heads' CHECK (manage_by IN ('admin','admin_and_heads')),
      repair_approval boolean NOT NULL DEFAULT true,
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('asset_settings')}

    CREATE TABLE asset_categories (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id        uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name           text NOT NULL,
      service_months int CHECK (service_months IS NULL OR service_months BETWEEN 1 AND 60),
      active         boolean NOT NULL DEFAULT true,
      sort_order     int NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX asset_categories_name ON asset_categories (bank_id, lower(name));
    ${RLS('asset_categories')}

    CREATE TABLE assets (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      tag             text NOT NULL,
      name            text NOT NULL,
      category_id     uuid NOT NULL REFERENCES asset_categories(id),
      org_unit_id     uuid NOT NULL REFERENCES org_units(id),
      holder_id       uuid REFERENCES users(id) ON DELETE SET NULL,
      status          text NOT NULL DEFAULT 'in_use' CHECK (status IN ('in_use','in_store','under_repair','disposed','lost')),
      condition       text NOT NULL DEFAULT 'good' CHECK (condition IN ('good','fair','poor','broken')),
      serial_no       text,
      model           text,
      purchase_date   date,
      purchase_cost   numeric(18,2) CHECK (purchase_cost IS NULL OR purchase_cost >= 0),
      warranty_until  date,
      next_service_on date,
      notes           text,
      created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX assets_tag ON assets (bank_id, lower(tag));
    CREATE INDEX assets_unit ON assets (org_unit_id, status);
    CREATE INDEX assets_holder ON assets (holder_id);
    ${RLS('assets')}

    CREATE TABLE asset_events (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      asset_id    uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      kind        text NOT NULL,
      body        text,
      cost        numeric(18,2),
      details     jsonb NOT NULL DEFAULT '{}',
      approval_id uuid REFERENCES approval_requests(id) ON DELETE SET NULL,
      user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
      at          timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX asset_events_asset ON asset_events (asset_id, at DESC);
    ${RLS('asset_events')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE asset_events, assets, asset_categories, asset_settings;
    DELETE FROM bank_modules WHERE module_key = 'assets';
  `);
}

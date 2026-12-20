import type { Knex } from 'knex';

// Any organisation, not only banks: the kind of organisation, positions it does not use (hidden),
// and extra positions of its own ("Deputy Zone Head") that work with the access of a standard position.
export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE banks ADD COLUMN org_type text NOT NULL DEFAULT 'bank' CHECK (org_type IN ('bank','government','company','other'));
    ALTER TABLE role_labels ADD COLUMN hidden boolean NOT NULL DEFAULT false;

    CREATE TABLE positions (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name        text NOT NULL,
      base_role   text NOT NULL CHECK (base_role IN ('bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant')),
      sort_order  int NOT NULL DEFAULT 0,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX positions_name ON positions (bank_id, lower(name));
    ALTER TABLE positions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE positions FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON positions USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));

    ALTER TABLE users ADD COLUMN position_id uuid REFERENCES positions(id) ON DELETE SET NULL;
  `);
}
export async function down(knex: Knex) {
  await knex.raw(`
    ALTER TABLE users DROP COLUMN position_id;
    DROP TABLE positions;
    ALTER TABLE role_labels DROP COLUMN hidden;
    ALTER TABLE banks DROP COLUMN org_type;
  `);
}

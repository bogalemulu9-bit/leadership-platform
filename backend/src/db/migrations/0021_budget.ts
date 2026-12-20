import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 17: budget and expenses. Each office's yearly budget per category, and expenses recorded against it
// (approved through Approvals when the organisation wants that).
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'budget', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE budget_settings (
      bank_id            uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      approval_required  boolean NOT NULL DEFAULT true,
      set_by             text NOT NULL DEFAULT 'admin' CHECK (set_by IN ('admin','admin_and_heads')),
      fiscal_start_month int NOT NULL DEFAULT 7 CHECK (fiscal_start_month BETWEEN 1 AND 12),
      warn_at            int NOT NULL DEFAULT 90 CHECK (warn_at BETWEEN 50 AND 100),
      updated_at         timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('budget_settings')}

    CREATE TABLE expense_categories (
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id    uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name       text NOT NULL,
      active     boolean NOT NULL DEFAULT true,
      sort_order int NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX expense_categories_name ON expense_categories (bank_id, lower(name));
    ${RLS('expense_categories')}

    CREATE TABLE budget_lines (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      org_unit_id uuid NOT NULL REFERENCES org_units(id) ON DELETE CASCADE,
      fiscal_year text NOT NULL,
      category_id uuid NOT NULL REFERENCES expense_categories(id) ON DELETE CASCADE,
      amount      numeric(18,2) NOT NULL CHECK (amount >= 0),
      updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
      updated_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (org_unit_id, fiscal_year, category_id)
    );
    ${RLS('budget_lines')}

    CREATE TABLE expenses (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      org_unit_id  uuid NOT NULL REFERENCES org_units(id),
      category_id  uuid NOT NULL REFERENCES expense_categories(id),
      fiscal_year  text NOT NULL,
      amount       numeric(18,2) NOT NULL CHECK (amount > 0),
      spent_on     date NOT NULL,
      description  text NOT NULL,
      vendor       text,
      receipt_ids  uuid[] NOT NULL DEFAULT '{}',
      status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
      approval_id  uuid REFERENCES approval_requests(id) ON DELETE SET NULL,
      created_by   uuid NOT NULL REFERENCES users(id),
      created_at   timestamptz NOT NULL DEFAULT now(),
      decided_at   timestamptz
    );
    CREATE INDEX expenses_unit_year ON expenses (org_unit_id, fiscal_year, status);
    CREATE INDEX expenses_by ON expenses (created_by, created_at DESC);
    ${RLS('expenses')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE expenses, budget_lines, expense_categories, budget_settings;
    DELETE FROM bank_modules WHERE module_key = 'budget';
  `);
}

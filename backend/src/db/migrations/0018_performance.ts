import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 14: performance management. Each organisation has its own KPI list (the branch KPIs of Phase 4 become
// part of it), each position its own KPIs with weights, targets per person and period, monthly results,
// and an evaluation per period (results plus behaviour, self-review, manager rating, acknowledgement).
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'performance', true FROM banks ON CONFLICT DO NOTHING;

    ALTER TABLE kpi_definitions DROP CONSTRAINT IF EXISTS kpi_definitions_unit_check;
    ALTER TABLE kpi_definitions ADD CONSTRAINT kpi_definitions_unit_check CHECK (unit IN ('ETB','%','count','days','score'));
    ALTER TABLE kpi_definitions
      -- Where the result comes from: typed in, the branch data uploads, or counted by the app.
      ADD COLUMN source text NOT NULL DEFAULT 'branch_data'
        CHECK (source IN ('manual','branch_data','visitors_served','tasks_on_time','attendance_rate')),
      -- How monthly results add up over a period: summed (deposits mobilised), the last month (a balance), or the average (a %).
      ADD COLUMN aggregate text NOT NULL DEFAULT 'last' CHECK (aggregate IN ('sum','last','average')),
      ADD COLUMN description text;

    CREATE TABLE pms_settings (
      bank_id             uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      period              text NOT NULL DEFAULT 'half' CHECK (period IN ('quarter','half','year')),
      fiscal_start_month  int NOT NULL DEFAULT 7 CHECK (fiscal_start_month BETWEEN 1 AND 12),
      results_weight      int NOT NULL DEFAULT 70 CHECK (results_weight BETWEEN 0 AND 100),
      entry               text NOT NULL DEFAULT 'self_then_manager' CHECK (entry IN ('self_then_manager','manager_only')),
      second_review       boolean NOT NULL DEFAULT false,
      bands               jsonb NOT NULL DEFAULT '[]',
      behaviours          jsonb NOT NULL DEFAULT '[]',
      updated_at          timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('pms_settings')}

    -- The KPIs of a position, with weights that add up to 100. For a standard position (role_key) or an organisation's own position.
    CREATE TABLE pms_position_kpis (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      role_key     text,
      position_id  uuid REFERENCES positions(id) ON DELETE CASCADE,
      kpi_id       uuid NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
      weight       numeric(5,1) NOT NULL CHECK (weight > 0 AND weight <= 100),
      sort_order   int NOT NULL DEFAULT 0,
      CHECK ((role_key IS NULL) <> (position_id IS NULL))
    );
    CREATE UNIQUE INDEX pms_position_kpis_one ON pms_position_kpis (bank_id, coalesce(role_key, ''), coalesce(position_id::text, ''), kpi_id);
    ${RLS('pms_position_kpis')}

    CREATE TABLE pms_targets (
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kpi_id      uuid NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
      period_key  text NOT NULL,
      target      numeric(18,2) NOT NULL,
      set_by      uuid REFERENCES users(id) ON DELETE SET NULL,
      updated_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, kpi_id, period_key)
    );
    ${RLS('pms_targets')}

    CREATE TABLE pms_results (
      bank_id       uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kpi_id        uuid NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
      month         text NOT NULL CHECK (month ~ '^\\d{4}-\\d{2}$'),
      value         numeric(18,2) NOT NULL,
      status        text NOT NULL CHECK (status IN ('submitted','confirmed','returned')),
      note          text,
      entered_by    uuid REFERENCES users(id) ON DELETE SET NULL,
      confirmed_by  uuid REFERENCES users(id) ON DELETE SET NULL,
      updated_at    timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, kpi_id, month)
    );
    ${RLS('pms_results')}

    CREATE TABLE pms_evaluations (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_key        text NOT NULL,
      status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','self_done','rated','acknowledged','reviewed')),
      self_comment      text,
      self_behaviours   jsonb,
      manager_id        uuid REFERENCES users(id) ON DELETE SET NULL,
      behaviours        jsonb,
      manager_comment   text,
      kpi_score         numeric(6,2),
      behaviour_score   numeric(6,2),
      total             numeric(6,2),
      band              text,
      employee_comment  text,
      reviewer_id       uuid REFERENCES users(id) ON DELETE SET NULL,
      reviewer_comment  text,
      self_at           timestamptz,
      rated_at          timestamptz,
      acknowledged_at   timestamptz,
      reviewed_at       timestamptz,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, period_key)
    );
    ${RLS('pms_evaluations')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE pms_evaluations, pms_results, pms_targets, pms_position_kpis, pms_settings;
    ALTER TABLE kpi_definitions DROP COLUMN source, DROP COLUMN aggregate, DROP COLUMN description;
    DELETE FROM kpi_definitions WHERE unit NOT IN ('ETB','%','count');
    ALTER TABLE kpi_definitions DROP CONSTRAINT IF EXISTS kpi_definitions_unit_check;
    ALTER TABLE kpi_definitions ADD CONSTRAINT kpi_definitions_unit_check CHECK (unit IN ('ETB','%','count'));
    DELETE FROM bank_modules WHERE module_key = 'performance';
  `);
}

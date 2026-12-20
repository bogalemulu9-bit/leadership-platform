import type { Knex } from 'knex';
import { insertBankDefaults } from '../../lib/bankDefaults';

// Phase 4: KPI uploads and dashboard, loan watchlist, branch visits, audit findings, key customers, staff records.
const TABLES = [
  'kpi_definitions',
  'upload_mappings',
  'uploads',
  'kpi_values',
  'checklist_templates',
  'visits',
  'visit_answers',
  'audit_findings',
  'watchlist_loans',
  'key_customers',
  'staff_records',
];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE kpi_definitions (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id),
      key               text NOT NULL,
      label             text NOT NULL,
      unit              text NOT NULL DEFAULT 'count' CHECK (unit IN ('ETB','%','count')),
      higher_is_better  boolean NOT NULL DEFAULT true,
      sort_order        integer NOT NULL DEFAULT 0,
      is_active         boolean NOT NULL DEFAULT true,
      UNIQUE (bank_id, key)
    );

    CREATE TABLE upload_mappings (
      bank_id  uuid NOT NULL REFERENCES banks(id),
      kind     text NOT NULL CHECK (kind IN ('kpi','watchlist')),
      mapping  jsonb NOT NULL DEFAULT '{}',
      PRIMARY KEY (bank_id, kind)
    );

    CREATE TABLE uploads (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id),
      kind         text NOT NULL CHECK (kind IN ('kpi','watchlist')),
      file_id      uuid REFERENCES files(id),
      file_name    text,
      period_date  date NOT NULL,
      uploaded_by  uuid NOT NULL REFERENCES users(id),
      status       text NOT NULL DEFAULT 'validated' CHECK (status IN ('validated','imported','discarded')),
      row_count    integer NOT NULL DEFAULT 0,
      error_count  integer NOT NULL DEFAULT 0,
      errors       jsonb NOT NULL DEFAULT '[]',
      parsed_rows  jsonb NOT NULL DEFAULT '[]',
      imported_at  timestamptz,
      created_at   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX uploads_bank ON uploads (bank_id, created_at DESC);

    CREATE TABLE kpi_values (
      bank_id      uuid NOT NULL REFERENCES banks(id),
      upload_id    uuid REFERENCES uploads(id),
      org_unit_id  uuid NOT NULL REFERENCES org_units(id),
      kpi_id       uuid NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
      period_date  date NOT NULL,
      plan         numeric(18,2),
      actual       numeric(18,2),
      PRIMARY KEY (org_unit_id, kpi_id, period_date)
    );
    CREATE INDEX kpi_values_period ON kpi_values (bank_id, period_date);

    CREATE TABLE checklist_templates (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      name        text NOT NULL,
      items       jsonb NOT NULL,
      is_default  boolean NOT NULL DEFAULT false,
      updated_at  timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE visits (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id),
      org_unit_id   uuid NOT NULL REFERENCES org_units(id),
      visitor_id    uuid NOT NULL REFERENCES users(id),
      template_id   uuid REFERENCES checklist_templates(id),
      items         jsonb NOT NULL,
      planned_date  date NOT NULL,
      status        text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','completed','cancelled')),
      score         numeric(5,1),
      note          text,
      completed_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX visits_unit ON visits (org_unit_id, planned_date);

    CREATE TABLE visit_answers (
      visit_id       uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
      bank_id        uuid NOT NULL REFERENCES banks(id),
      item_key       text NOT NULL,
      answer         text NOT NULL CHECK (answer IN ('ok','issue','na')),
      note           text,
      photo_file_id  uuid REFERENCES files(id),
      PRIMARY KEY (visit_id, item_key)
    );

    CREATE TABLE audit_findings (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id),
      org_unit_id       uuid NOT NULL REFERENCES org_units(id),
      created_by        uuid NOT NULL REFERENCES users(id),
      finding           text NOT NULL,
      source            text NOT NULL DEFAULT 'own_visit' CHECK (source IN ('internal_audit','regulator','own_visit')),
      severity          text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high')),
      responsible_id    uuid REFERENCES users(id),
      due_date          date NOT NULL,
      status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','closed')),
      closing_note      text,
      evidence_file_id  uuid REFERENCES files(id),
      visit_id          uuid REFERENCES visits(id),
      closed_at         timestamptz,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      deleted_at        timestamptz
    );
    CREATE INDEX findings_unit ON audit_findings (org_unit_id, status) WHERE deleted_at IS NULL;

    CREATE TABLE watchlist_loans (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id),
      org_unit_id       uuid NOT NULL REFERENCES org_units(id),
      upload_id         uuid REFERENCES uploads(id),
      borrower_name     text NOT NULL,
      amount            numeric(18,2) NOT NULL,
      days_overdue      integer,
      next_action       text,
      next_action_date  date,
      resolved_at       timestamptz,
      created_by        uuid NOT NULL REFERENCES users(id),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX watchlist_unit ON watchlist_loans (org_unit_id) WHERE resolved_at IS NULL;

    CREATE TABLE key_customers (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id            uuid NOT NULL REFERENCES banks(id),
      org_unit_id        uuid NOT NULL REFERENCES org_units(id),
      owner_id           uuid NOT NULL REFERENCES users(id),
      name               text NOT NULL,
      phone              text,
      relationship       text CHECK (relationship IN ('depositor','borrower','both')),
      last_contact_date  date,
      next_contact_date  date,
      note               text,
      created_at         timestamptz NOT NULL DEFAULT now(),
      updated_at         timestamptz NOT NULL DEFAULT now(),
      deleted_at         timestamptz
    );

    CREATE TABLE staff_records (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id),
      author_id         uuid NOT NULL REFERENCES users(id),
      employee_user_id  uuid REFERENCES users(id),
      employee_name     text NOT NULL,
      type              text NOT NULL CHECK (type IN ('note','mistake','good_work','warning')),
      what_happened     text NOT NULL,
      event_date        date NOT NULL DEFAULT current_date,
      action_taken      text CHECK (action_taken IN ('comment','advice','first_warning','final_warning','escalated')),
      follow_up_date    date,
      evidence_file_id  uuid REFERENCES files(id),
      status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','improved','escalated','closed')),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      deleted_at        timestamptz
    );
    CREATE INDEX staff_author ON staff_records (author_id, employee_name) WHERE deleted_at IS NULL;
  `);
  for (const t of TABLES) {
    await knex.raw(`
      ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
    `);
  }
  // Defaults for banks that already exist (row-level security needs the platform flag for this).
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  const banks = await knex('banks').select('id');
  for (const b of banks) await insertBankDefaults(knex, b.id);
}

export async function down(knex: Knex) {
  await knex.raw(
    `DROP TABLE IF EXISTS staff_records, key_customers, watchlist_loans, audit_findings, visit_answers, visits, checklist_templates, kpi_values, uploads, upload_mappings, kpi_definitions CASCADE;`,
  );
}

import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 21: complaints and incidents. Customer complaints and internal incidents per office, with a number,
// a handler, a deadline, history, escalation when overdue, and an optional SMS to the customer.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'complaints', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE complaint_settings (
      bank_id         uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      complaint_days  int NOT NULL DEFAULT 5 CHECK (complaint_days BETWEEN 1 AND 90),
      incident_days   int NOT NULL DEFAULT 3 CHECK (incident_days BETWEEN 1 AND 90),
      escalate        boolean NOT NULL DEFAULT true,
      sms_acknowledge boolean NOT NULL DEFAULT false,
      sms_template    text,
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('complaint_settings')}

    CREATE TABLE case_categories (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      kind         text NOT NULL CHECK (kind IN ('complaint','incident')),
      name         text NOT NULL,
      description  text,
      days         int CHECK (days IS NULL OR days BETWEEN 1 AND 90),
      confidential boolean NOT NULL DEFAULT false,
      active       boolean NOT NULL DEFAULT true,
      sort_order   int NOT NULL DEFAULT 0,
      archived_at  timestamptz
    );
    CREATE UNIQUE INDEX case_categories_name ON case_categories (bank_id, kind, lower(name)) WHERE archived_at IS NULL;
    ${RLS('case_categories')}

    CREATE TABLE cases (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id        uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      kind           text NOT NULL CHECK (kind IN ('complaint','incident')),
      number         text NOT NULL,
      category_id    uuid NOT NULL REFERENCES case_categories(id),
      title          text NOT NULL,
      description    text,
      org_unit_id    uuid NOT NULL REFERENCES org_units(id),
      customer_name  text,
      customer_phone text,
      channel        text NOT NULL DEFAULT 'in_person',
      severity       text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high','critical')),
      status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
      confidential   boolean NOT NULL DEFAULT false,
      assigned_to    uuid REFERENCES users(id) ON DELETE SET NULL,
      occurred_at    timestamptz,
      due_on         date NOT NULL,
      resolution     text,
      resolved_at    timestamptz,
      escalated_at   timestamptz,
      reported_by    uuid NOT NULL REFERENCES users(id),
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX cases_number ON cases (bank_id, number);
    CREATE INDEX cases_unit ON cases (org_unit_id, status);
    CREATE INDEX cases_assigned ON cases (assigned_to, status);
    ${RLS('cases')}

    CREATE TABLE case_events (
      id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id  uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      case_id  uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      kind     text NOT NULL,
      body     text,
      details  jsonb NOT NULL DEFAULT '{}',
      user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      at       timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX case_events_case ON case_events (case_id, at DESC);
    ${RLS('case_events')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE case_events, cases, case_categories, complaint_settings;
    DELETE FROM bank_modules WHERE module_key = 'complaints';
  `);
}

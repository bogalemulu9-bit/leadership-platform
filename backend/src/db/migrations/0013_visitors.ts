import type { Knex } from 'knex';

const ROLES =
  "'super_admin','bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant','reception'";
const BASE_ROLES =
  "'bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant','reception'";
const OLD_ROLES =
  "'super_admin','bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant'";
const OLD_BASE = "'bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant'";

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Visitors and reception: the gate registers people who come to see a leader, the assistant queues them,
// the leader sees them on Today. A new standard position "Reception" for gate officers.
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_key_check;
    ALTER TABLE users ADD CONSTRAINT users_role_key_check CHECK (role_key IN (${ROLES}));
    ALTER TABLE positions DROP CONSTRAINT IF EXISTS positions_base_role_check;
    ALTER TABLE positions ADD CONSTRAINT positions_base_role_check CHECK (base_role IN (${BASE_ROLES}));

    INSERT INTO role_labels (bank_id, role_key, label) SELECT id, 'reception', 'Reception' FROM banks ON CONFLICT DO NOTHING;
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'visitors', true FROM banks ON CONFLICT DO NOTHING;

    -- One row per organisation. Chosen by the Super Admin (or the organisation admin).
    CREATE TABLE visitor_settings (
      bank_id              uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      gate_device          text NOT NULL DEFAULT 'both' CHECK (gate_device IN ('phone','tablet','both')),
      reception_can_book   boolean NOT NULL DEFAULT false,
      sms_appointment      boolean NOT NULL DEFAULT true,
      sms_queue            boolean NOT NULL DEFAULT false,
      sms_call_in          boolean NOT NULL DEFAULT false,
      sms_language         text NOT NULL DEFAULT 'am' CHECK (sms_language IN ('en','am','both')),
      sms_template_en      text,
      sms_template_am      text,
      retention_days       int NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 30 AND 365),
      updated_at           timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('visitor_settings')}

    CREATE TABLE visitor_case_types (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name        text NOT NULL,
      sort_order  int NOT NULL DEFAULT 0,
      active      boolean NOT NULL DEFAULT true,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX visitor_case_types_name ON visitor_case_types (bank_id, lower(name));
    ${RLS('visitor_case_types')}

    -- An appointment the assistant books for a visitor: who comes, their phone, the case.
    ALTER TABLE appointments
      ADD COLUMN visitor_name  text,
      ADD COLUMN visitor_phone text,
      ADD COLUMN case_type_id  uuid REFERENCES visitor_case_types(id) ON DELETE SET NULL,
      ADD COLUMN booked_by     uuid REFERENCES users(id) ON DELETE SET NULL;
    CREATE INDEX appointments_visitor_phone ON appointments (bank_id, visitor_phone) WHERE visitor_phone IS NOT NULL;

    CREATE TABLE visitor_visits (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      unit_id         uuid REFERENCES org_units(id) ON DELETE SET NULL,
      host_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      registered_by   uuid REFERENCES users(id) ON DELETE SET NULL,
      appointment_id  uuid REFERENCES appointments(id) ON DELETE SET NULL,
      visit_date      date NOT NULL,
      name            text,
      phone           text,
      case_type_id    uuid REFERENCES visitor_case_types(id) ON DELETE SET NULL,
      purpose         text,
      party_size      int NOT NULL DEFAULT 1 CHECK (party_size BETWEEN 1 AND 50),
      status          text NOT NULL CHECK (status IN ('waiting','queued','called','in_meeting','done','redirected','rescheduled','declined','left')),
      queue_no        int,
      arrived_at      timestamptz NOT NULL DEFAULT now(),
      accepted_at     timestamptz,
      called_at       timestamptz,
      started_at      timestamptz,
      ended_at        timestamptz,
      left_at         timestamptz,
      handled_by      uuid REFERENCES users(id) ON DELETE SET NULL,
      reason          text,
      redirected_to   uuid REFERENCES users(id) ON DELETE SET NULL,
      private_note    text,
      anonymised_at   timestamptz,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX visitor_visits_day ON visitor_visits (bank_id, visit_date, host_id);
    CREATE INDEX visitor_visits_phone ON visitor_visits (bank_id, phone) WHERE phone IS NOT NULL;
    CREATE UNIQUE INDEX visitor_visits_queue ON visitor_visits (host_id, visit_date, queue_no) WHERE queue_no IS NOT NULL;
    ${RLS('visitor_visits')}
  `);
}

export async function down(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE visitor_visits;
    ALTER TABLE appointments DROP COLUMN visitor_name, DROP COLUMN visitor_phone, DROP COLUMN case_type_id, DROP COLUMN booked_by;
    DROP TABLE visitor_case_types;
    DROP TABLE visitor_settings;
    DELETE FROM users WHERE role_key = 'reception';
    DELETE FROM role_labels WHERE role_key = 'reception';
    DELETE FROM bank_modules WHERE module_key = 'visitors';
    UPDATE positions SET base_role = 'branch_officer' WHERE base_role = 'reception';
    ALTER TABLE positions DROP CONSTRAINT IF EXISTS positions_base_role_check;
    ALTER TABLE positions ADD CONSTRAINT positions_base_role_check CHECK (base_role IN (${OLD_BASE}));
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_key_check;
    ALTER TABLE users ADD CONSTRAINT users_role_key_check CHECK (role_key IN (${OLD_ROLES}));
  `);
}

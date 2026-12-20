import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 13: employee profiles, leave with approval, and attendance (phone, phone at the office, supervisor, or machine import).
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'people', true FROM banks ON CONFLICT DO NOTHING;

    -- One row per organisation, chosen by the Super Admin (or the organisation admin).
    CREATE TABLE people_settings (
      bank_id             uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      attendance_methods  text[] NOT NULL DEFAULT '{phone,supervisor}',
      work_days           int[] NOT NULL DEFAULT '{1,2,3,4,5}',
      work_start          time NOT NULL DEFAULT '08:30',
      work_end            time NOT NULL DEFAULT '17:30',
      late_after_minutes  int NOT NULL DEFAULT 15 CHECK (late_after_minutes BETWEEN 0 AND 240),
      office_radius_m     int NOT NULL DEFAULT 300 CHECK (office_radius_m BETWEEN 50 AND 5000),
      leave_approval      text NOT NULL DEFAULT 'manager' CHECK (leave_approval IN ('manager','manager_then_hr')),
      hr_user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
      profile_visibility  text NOT NULL DEFAULT 'managers' CHECK (profile_visibility IN ('managers','everyone')),
      holidays            date[] NOT NULL DEFAULT '{}',
      updated_at          timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('people_settings')}

    -- Where each office is, to check "at the office" when checking in on the phone.
    ALTER TABLE org_units ADD COLUMN latitude double precision, ADD COLUMN longitude double precision;

    CREATE TABLE employee_profiles (
      user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      bank_id          uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      employee_no      text,
      manager_id       uuid REFERENCES users(id) ON DELETE SET NULL,
      start_date       date,
      work_phone       text,
      emergency_name   text,
      emergency_phone  text,
      note             text,
      updated_at       timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX employee_profiles_no ON employee_profiles (bank_id, lower(employee_no)) WHERE employee_no IS NOT NULL;
    CREATE INDEX employee_profiles_manager ON employee_profiles (manager_id);
    ${RLS('employee_profiles')}

    CREATE TABLE leave_types (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id              uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name                 text NOT NULL,
      days_per_year        numeric(6,1),
      extra_every_2_years  numeric(4,1) NOT NULL DEFAULT 0,
      paid                 boolean NOT NULL DEFAULT true,
      needs_document       boolean NOT NULL DEFAULT false,
      active               boolean NOT NULL DEFAULT true,
      sort_order           int NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX leave_types_name ON leave_types (bank_id, lower(name));
    ${RLS('leave_types')}

    CREATE TABLE leave_requests (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      leave_type_id   uuid NOT NULL REFERENCES leave_types(id),
      start_date      date NOT NULL,
      end_date        date NOT NULL CHECK (end_date >= start_date),
      days            numeric(6,1) NOT NULL,
      reason          text,
      status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','pending_hr','approved','declined','cancelled')),
      manager_id      uuid REFERENCES users(id) ON DELETE SET NULL,
      manager_at      timestamptz,
      hr_by           uuid REFERENCES users(id) ON DELETE SET NULL,
      hr_at           timestamptz,
      decision_note   text,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX leave_requests_user ON leave_requests (user_id, start_date);
    CREATE INDEX leave_requests_manager ON leave_requests (manager_id, status);
    CREATE INDEX leave_requests_days ON leave_requests (bank_id, start_date, end_date) WHERE status = 'approved';
    ${RLS('leave_requests')}

    -- Days carried over or granted by HR (positive) or taken outside the app (negative), per type and year.
    CREATE TABLE leave_adjustments (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id        uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      leave_type_id  uuid NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
      year           int NOT NULL,
      days           numeric(6,1) NOT NULL,
      note           text,
      created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('leave_adjustments')}

    CREATE TABLE attendance (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id        uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date      date NOT NULL,
      check_in       timestamptz,
      check_out      timestamptz,
      status         text NOT NULL CHECK (status IN ('present','late','absent','leave','field','holiday')),
      method         text NOT NULL CHECK (method IN ('phone','phone_location','supervisor','device_import')),
      distance_m     int,
      at_office      boolean,
      marked_by      uuid REFERENCES users(id) ON DELETE SET NULL,
      note           text,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, work_date)
    );
    CREATE INDEX attendance_day ON attendance (bank_id, work_date);
    ${RLS('attendance')}
  `);
}

export async function down(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE attendance, leave_adjustments, leave_requests, leave_types, employee_profiles, people_settings;
    ALTER TABLE org_units DROP COLUMN latitude, DROP COLUMN longitude;
    DELETE FROM bank_modules WHERE module_key = 'people';
  `);
}

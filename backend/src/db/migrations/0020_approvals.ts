import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 16: approvals. Request types with their approval steps, requests, each step's decision, attachments.
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'approvals', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE approval_types (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      key         text,
      name        text NOT NULL,
      description text,
      has_amount  boolean NOT NULL DEFAULT false,
      steps       jsonb NOT NULL DEFAULT '[]',
      active      boolean NOT NULL DEFAULT true,
      sort_order  int NOT NULL DEFAULT 0,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX approval_types_name ON approval_types (bank_id, lower(name));
    ${RLS('approval_types')}

    CREATE TABLE approval_requests (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      type_id      uuid NOT NULL REFERENCES approval_types(id),
      title        text NOT NULL,
      details      text,
      amount       numeric(18,2) CHECK (amount IS NULL OR amount >= 0),
      requested_by uuid NOT NULL REFERENCES users(id),
      org_unit_id  uuid REFERENCES org_units(id) ON DELETE SET NULL,
      status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','returned','cancelled')),
      round        int NOT NULL DEFAULT 1,
      source_type  text,
      source_id    uuid,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      decided_at   timestamptz
    );
    CREATE INDEX approval_requests_by ON approval_requests (requested_by, created_at DESC);
    CREATE INDEX approval_requests_bank ON approval_requests (bank_id, status);
    ${RLS('approval_requests')}

    CREATE TABLE approval_steps (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      request_id  uuid NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      round       int NOT NULL DEFAULT 1,
      step_no     int NOT NULL,
      approver_id uuid NOT NULL REFERENCES users(id),
      status      text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','pending','approved','rejected','returned')),
      comment     text,
      decided_at  timestamptz,
      UNIQUE (request_id, round, step_no)
    );
    CREATE INDEX approval_steps_approver ON approval_steps (approver_id, status);
    ${RLS('approval_steps')}

    CREATE TABLE approval_files (
      request_id  uuid NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
      file_id     uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      added_by    uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (request_id, file_id)
    );
    ${RLS('approval_files')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE approval_files, approval_steps, approval_requests, approval_types;
    DELETE FROM bank_modules WHERE module_key = 'approvals';
  `);
}

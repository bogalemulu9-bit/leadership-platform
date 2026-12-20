import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 20: the document library. Policies, procedures, circulars and forms, with versions, readers,
// read-and-confirm, and sign-off through Approvals for the kinds of document that need it.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'documents', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE document_settings (
      bank_id        uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      publish_by     text NOT NULL DEFAULT 'admin_and_heads' CHECK (publish_by IN ('admin','admin_and_heads')),
      notify_readers boolean NOT NULL DEFAULT true,
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('document_settings')}

    CREATE TABLE document_types (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name          text NOT NULL,
      description   text,
      needs_signoff boolean NOT NULL DEFAULT false,
      must_confirm  boolean NOT NULL DEFAULT false,
      active        boolean NOT NULL DEFAULT true,
      sort_order    int NOT NULL DEFAULT 0,
      archived_at   timestamptz
    );
    CREATE UNIQUE INDEX document_types_name ON document_types (bank_id, lower(name)) WHERE archived_at IS NULL;
    ${RLS('document_types')}

    CREATE TABLE documents (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      type_id       uuid NOT NULL REFERENCES document_types(id),
      title         text NOT NULL,
      description   text,
      reference_no  text,
      org_unit_id   uuid REFERENCES org_units(id) ON DELETE SET NULL,
      audience      text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','units','roles')),
      unit_ids      uuid[] NOT NULL DEFAULT '{}',
      role_keys     text[] NOT NULL DEFAULT '{}',
      must_confirm  boolean NOT NULL DEFAULT false,
      status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','published','archived')),
      version       int NOT NULL DEFAULT 1,
      effective_on  date,
      review_on     date,
      tags          text[] NOT NULL DEFAULT '{}',
      approval_id   uuid REFERENCES approval_requests(id) ON DELETE SET NULL,
      created_by    uuid NOT NULL REFERENCES users(id),
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      published_at  timestamptz
    );
    CREATE INDEX documents_bank ON documents (bank_id, status, updated_at DESC);
    ${RLS('documents')}

    CREATE TABLE document_versions (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      version     int NOT NULL,
      file_id     uuid NOT NULL REFERENCES files(id),
      note        text,
      uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (document_id, version)
    );
    ${RLS('document_versions')}

    CREATE TABLE document_reads (
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      document_id  uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      version      int NOT NULL,
      opened_at    timestamptz NOT NULL DEFAULT now(),
      confirmed_at timestamptz,
      PRIMARY KEY (document_id, user_id, version)
    );
    ${RLS('document_reads')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE document_reads, document_versions, documents, document_types, document_settings;
    DELETE FROM bank_modules WHERE module_key = 'documents';
  `);
}

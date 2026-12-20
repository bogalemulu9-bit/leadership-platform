import type { Knex } from 'knex';

// Phase 1 tables: tenancy, structure, users, files, notifications, audit.
// Every tenant table carries bank_id and is protected by row-level security.
const TENANT_TABLES = [
  'bank_modules',
  'role_labels',
  'org_level_labels',
  'org_units',
  'label_requests',
  'users',
  'assistant_links',
  'files',
  'notifications',
  'audit_log',
];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    CREATE EXTENSION IF NOT EXISTS ltree;

    CREATE OR REPLACE FUNCTION app_bank_ok(b uuid) RETURNS boolean
    LANGUAGE sql STABLE AS $$
      SELECT current_setting('app.is_platform', true) = 'on'
          OR b = nullif(current_setting('app.bank_id', true), '')::uuid
    $$;

    CREATE TABLE banks (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name           text NOT NULL,
      short_name     text NOT NULL UNIQUE,
      logo_file_id   uuid,
      primary_color  text NOT NULL DEFAULT '#0B2F5B',
      accent_color   text NOT NULL DEFAULT '#F7941D',
      timezone       text NOT NULL DEFAULT 'Africa/Addis_Ababa',
      status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
      settings       jsonb NOT NULL DEFAULT '{}',
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE bank_modules (
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      module_key  text NOT NULL,
      enabled     boolean NOT NULL DEFAULT true,
      PRIMARY KEY (bank_id, module_key)
    );

    CREATE TABLE role_labels (
      bank_id   uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      role_key  text NOT NULL,
      label     text NOT NULL,
      PRIMARY KEY (bank_id, role_key)
    );

    CREATE TABLE org_level_labels (
      bank_id  uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      level    smallint NOT NULL,
      label    text NOT NULL,
      PRIMARY KEY (bank_id, level)
    );

    CREATE TABLE org_units (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      parent_id   uuid REFERENCES org_units(id),
      level       smallint NOT NULL,
      name        text NOT NULL,
      code        text,
      path        ltree NOT NULL,
      is_active   boolean NOT NULL DEFAULT true,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (bank_id, code)
    );
    CREATE INDEX org_units_path_gist ON org_units USING gist (path);
    CREATE INDEX org_units_bank ON org_units (bank_id);

    CREATE TABLE users (
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id               uuid REFERENCES banks(id),
      org_unit_id           uuid REFERENCES org_units(id),
      role_key              text NOT NULL CHECK (role_key IN ('super_admin','bank_admin','regional_director','area_manager','area_officer','branch_manager','branch_supervisor','branch_officer','assistant')),
      full_name             text NOT NULL,
      email                 text NOT NULL,
      phone                 text,
      password_hash         text NOT NULL,
      pin_hash              text,
      failed_pins           int NOT NULL DEFAULT 0,
      must_change_password  boolean NOT NULL DEFAULT true,
      failed_logins         int NOT NULL DEFAULT 0,
      locked_until          timestamptz,
      status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
      last_login_at         timestamptz,
      created_at            timestamptz NOT NULL DEFAULT now(),
      updated_at            timestamptz NOT NULL DEFAULT now(),
      CHECK ((role_key = 'super_admin') = (bank_id IS NULL))
    );
    CREATE UNIQUE INDEX users_email_unique ON users (lower(email));
    CREATE INDEX users_bank_unit ON users (bank_id, org_unit_id);

    CREATE TABLE label_requests (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      role_key      text NOT NULL,
      label         text NOT NULL,
      reason        text,
      status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      requested_by  uuid NOT NULL REFERENCES users(id),
      decided_by    uuid REFERENCES users(id),
      decided_at    timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE user_settings (
      user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme               text NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark','system')),
      font_size           text NOT NULL DEFAULT 'medium' CHECK (font_size IN ('small','medium','large')),
      layout              text NOT NULL DEFAULT 'tabs' CHECK (layout IN ('tabs','sidebar')),
      home_order          jsonb NOT NULL DEFAULT '[]',
      notification_prefs  jsonb NOT NULL DEFAULT '{}',
      photo_file_id       uuid,
      email_signature     text,
      updated_at          timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE assistant_links (
      bank_id       uuid NOT NULL REFERENCES banks(id),
      assistant_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      principal_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at    timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (assistant_id, principal_id)
    );

    CREATE TABLE refresh_tokens (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash   text NOT NULL UNIQUE,
      device_info  text,
      expires_at   timestamptz NOT NULL,
      revoked_at   timestamptz,
      created_at   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX refresh_tokens_user ON refresh_tokens (user_id);

    CREATE TABLE device_tokens (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform      text NOT NULL CHECK (platform IN ('android','ios','web')),
      push_token    text NOT NULL UNIQUE,
      last_seen_at  timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE files (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid REFERENCES banks(id),
      owner_id     uuid REFERENCES users(id),
      is_private   boolean NOT NULL DEFAULT false,
      storage_key  text NOT NULL UNIQUE,
      file_name    text NOT NULL,
      mime_type    text NOT NULL,
      size_bytes   bigint NOT NULL,
      sha256       text NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE notifications (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event       text NOT NULL,
      title       text NOT NULL,
      body        text,
      link        text,
      read_at     timestamptz,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);

    CREATE TABLE audit_log (
      id          bigserial PRIMARY KEY,
      bank_id     uuid,
      user_id     uuid,
      action      text NOT NULL,
      entity      text NOT NULL,
      entity_id   uuid,
      before      jsonb,
      after       jsonb,
      ip          text,
      user_agent  text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_log_bank_time ON audit_log (bank_id, created_at DESC);
  `);

  for (const t of TENANT_TABLES) {
    await knex.raw(`
      ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${t}
        USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
    `);
  }
  // Banks: a bank user can read only their own bank row; only platform context can write.
  await knex.raw(`
    ALTER TABLE banks ENABLE ROW LEVEL SECURITY;
    ALTER TABLE banks FORCE ROW LEVEL SECURITY;
    CREATE POLICY bank_read ON banks FOR SELECT USING (app_bank_ok(id));
    CREATE POLICY bank_write ON banks FOR ALL
      USING (current_setting('app.is_platform', true) = 'on')
      WITH CHECK (current_setting('app.is_platform', true) = 'on');
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS audit_log, notifications, files, device_tokens, refresh_tokens, assistant_links,
      user_settings, label_requests, users, org_units, org_level_labels, role_labels, bank_modules, banks CASCADE;
    DROP FUNCTION IF EXISTS app_bank_ok(uuid);
  `);
}

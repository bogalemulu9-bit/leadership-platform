import type { Knex } from 'knex';

// Phase 5: integrations (SMS, Telegram), job queue, broadcasts, team groups and chat, email.
const TABLES = [
  'integrations',
  'jobs',
  'broadcasts',
  'broadcast_deliveries',
  'channels',
  'messages',
  'message_reads',
  'mail_accounts',
  'mail_messages',
  'mail_drafts',
];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE integrations (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      kind        text NOT NULL CHECK (kind IN ('sms','telegram')),
      provider    text NOT NULL,
      config_enc  bytea NOT NULL,
      public      jsonb NOT NULL DEFAULT '{}',
      enabled     boolean NOT NULL DEFAULT true,
      status      text,
      updated_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (bank_id, kind)
    );

    -- Background work (SMS, Telegram), retried with back-off. Claimed with FOR UPDATE SKIP LOCKED.
    CREATE TABLE jobs (
      id            bigserial PRIMARY KEY,
      bank_id       uuid REFERENCES banks(id),
      kind          text NOT NULL,
      payload       jsonb NOT NULL DEFAULT '{}',
      status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
      attempts      integer NOT NULL DEFAULT 0,
      max_attempts  integer NOT NULL DEFAULT 5,
      run_at        timestamptz NOT NULL DEFAULT now(),
      locked_at     timestamptz,
      last_error    text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      done_at       timestamptz
    );
    CREATE INDEX jobs_due ON jobs (run_at) WHERE status = 'queued';

    CREATE TABLE broadcasts (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id          uuid NOT NULL REFERENCES banks(id),
      sender_id        uuid NOT NULL REFERENCES users(id),
      message          text NOT NULL,
      channels         text[] NOT NULL,
      target           jsonb NOT NULL,
      target_label     text NOT NULL,
      recipient_count  integer NOT NULL,
      sms_count        integer NOT NULL DEFAULT 0,
      created_at       timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE channels (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id),
      kind         text NOT NULL CHECK (kind IN ('team','telegram')),
      name         text NOT NULL,
      org_unit_id  uuid REFERENCES org_units(id),
      external_id  text,
      link_code    text UNIQUE,
      created_by   uuid REFERENCES users(id),
      is_active    boolean NOT NULL DEFAULT true,
      created_at   timestamptz NOT NULL DEFAULT now(),
      UNIQUE (bank_id, kind, external_id)
    );
    CREATE UNIQUE INDEX channels_team_unit ON channels (org_unit_id) WHERE kind = 'team';

    CREATE TABLE broadcast_deliveries (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id),
      broadcast_id  uuid NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
      channel       text NOT NULL CHECK (channel IN ('app','sms','telegram')),
      user_id       uuid REFERENCES users(id),
      contact_id    uuid REFERENCES contacts(id),
      channel_id    uuid REFERENCES channels(id),
      name          text,
      address       text,
      status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
      error         text,
      provider_ref  text,
      updated_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX deliveries_broadcast ON broadcast_deliveries (broadcast_id);

    CREATE TABLE messages (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id              uuid NOT NULL REFERENCES banks(id),
      channel_id           uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      sender_user_id       uuid REFERENCES users(id),
      sender_external      text,
      body                 text,
      file_id              uuid REFERENCES files(id),
      external_message_id  text,
      delivery             text CHECK (delivery IN ('queued','sent','failed')),
      sent_at              timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX messages_channel_time ON messages (channel_id, sent_at DESC);

    CREATE TABLE message_reads (
      channel_id    uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_id       uuid NOT NULL REFERENCES banks(id),
      last_read_at  timestamptz NOT NULL,
      PRIMARY KEY (channel_id, user_id)
    );

    CREATE TABLE mail_accounts (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id          uuid NOT NULL REFERENCES banks(id),
      user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider         text NOT NULL DEFAULT 'imap' CHECK (provider IN ('imap','m365','gmail')),
      email_address    text NOT NULL,
      display_name     text,
      credentials_enc  bytea NOT NULL,
      settings         jsonb NOT NULL DEFAULT '{}',
      status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','reauth_needed','disabled')),
      last_error       text,
      last_sync_at     timestamptz,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, email_address)
    );

    -- Header cache only; bodies are fetched from the mail server when opened.
    CREATE TABLE mail_messages (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id          uuid NOT NULL REFERENCES banks(id),
      account_id       uuid NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
      folder           text NOT NULL,
      uid              bigint NOT NULL,
      message_id       text,
      from_addr        text,
      from_name        text,
      to_addrs         text[] NOT NULL DEFAULT '{}',
      cc_addrs         text[] NOT NULL DEFAULT '{}',
      subject          text,
      received_at      timestamptz NOT NULL,
      is_read          boolean NOT NULL DEFAULT false,
      has_attachments  boolean NOT NULL DEFAULT false,
      UNIQUE (account_id, folder, uid)
    );
    CREATE INDEX mail_messages_list ON mail_messages (account_id, folder, received_at DESC);

    CREATE TABLE mail_drafts (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id),
      account_id      uuid NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
      owner_id        uuid NOT NULL REFERENCES users(id),
      author_id       uuid NOT NULL REFERENCES users(id),
      to_addrs        text[] NOT NULL DEFAULT '{}',
      cc_addrs        text[] NOT NULL DEFAULT '{}',
      bcc_addrs       text[] NOT NULL DEFAULT '{}',
      subject         text NOT NULL DEFAULT '',
      body_text       text NOT NULL DEFAULT '',
      attachment_ids  uuid[] NOT NULL DEFAULT '{}',
      in_reply_to     text,
      status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','sent','failed')),
      error           text,
      sent_at         timestamptz,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
  `);
  for (const t of TABLES) {
    await knex.raw(`
      ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
    `);
  }
}

export async function down(knex: Knex) {
  await knex.raw(
    `DROP TABLE IF EXISTS mail_drafts, mail_messages, mail_accounts, message_reads, messages, broadcast_deliveries, channels, broadcasts, jobs, integrations CASCADE;`,
  );
}

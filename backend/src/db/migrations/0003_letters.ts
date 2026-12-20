import type { Knex } from 'knex';

// Phase 3: letter generator. Signer profiles (signature, stamp, letterhead, memo numbering),
// letters with a draft -> submit -> sign flow, comments, share links.
const TABLES = ['signer_profiles', 'memo_counters', 'letters', 'letter_events', 'letter_shares'];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE signer_profiles (
      user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      bank_id            uuid NOT NULL REFERENCES banks(id),
      name_on_letter     text,
      title_on_letter    text,
      title_on_letter_am text,
      signature_file_id  uuid REFERENCES files(id),
      stamp_file_id      uuid REFERENCES files(id),
      letterhead_file_id uuid REFERENCES files(id),
      letterhead_top     integer NOT NULL DEFAULT 150 CHECK (letterhead_top BETWEEN 60 AND 300),
      memo_prefix        text NOT NULL DEFAULT '',
      memo_format        text NOT NULL DEFAULT '{PREFIX}/{SEQ}/{YEAR}',
      closing_en         text NOT NULL DEFAULT 'Yours sincerely,',
      closing_am         text NOT NULL DEFAULT 'ከሰላምታ ጋር',
      updated_at         timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE memo_counters (
      bank_id    uuid NOT NULL REFERENCES banks(id),
      user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period     text NOT NULL,
      last_seq   integer NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, period)
    );

    CREATE TABLE letters (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id            uuid NOT NULL REFERENCES banks(id),
      org_unit_id        uuid REFERENCES org_units(id),
      signer_id          uuid NOT NULL REFERENCES users(id),
      drafter_id         uuid NOT NULL REFERENCES users(id),
      language           text NOT NULL DEFAULT 'en' CHECK (language IN ('en','am')),
      recipient_name     text NOT NULL,
      recipient_title    text,
      recipient_org      text,
      recipient_address  text,
      subject            text NOT NULL,
      body               text NOT NULL,
      cc                 text,
      their_ref          text,
      enclosures         text,
      status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','changes_requested','signed','withdrawn')),
      memo_number        text,
      letter_date        date,
      signer_name        text,
      signer_title       text,
      verify_code        text UNIQUE,
      pdf_file_id        uuid REFERENCES files(id),
      pdf_sha256         text,
      submitted_at       timestamptz,
      signed_at          timestamptz,
      withdrawn_at       timestamptz,
      withdraw_reason    text,
      created_at         timestamptz NOT NULL DEFAULT now(),
      updated_at         timestamptz NOT NULL DEFAULT now(),
      deleted_at         timestamptz
    );
    CREATE INDEX letters_signer ON letters (signer_id, status) WHERE deleted_at IS NULL;
    CREATE INDEX letters_drafter ON letters (drafter_id, status) WHERE deleted_at IS NULL;
    CREATE UNIQUE INDEX letters_memo_unique ON letters (signer_id, memo_number) WHERE memo_number IS NOT NULL;

    CREATE TABLE letter_events (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      letter_id   uuid NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
      author_id   uuid NOT NULL REFERENCES users(id),
      kind        text NOT NULL CHECK (kind IN ('comment','submitted','changes_requested','edited','signed','withdrawn','shared')),
      body        text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX letter_events_letter ON letter_events (letter_id, created_at);

    CREATE TABLE letter_shares (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id),
      letter_id       uuid NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
      token_hash      text NOT NULL UNIQUE,
      created_by      uuid NOT NULL REFERENCES users(id),
      expires_at      timestamptz,
      revoked_at      timestamptz,
      view_count      integer NOT NULL DEFAULT 0,
      last_viewed_at  timestamptz,
      created_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX letter_shares_letter ON letter_shares (letter_id);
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
  await knex.raw(`DROP TABLE IF EXISTS letter_shares, letter_events, letters, memo_counters, signer_profiles CASCADE;`);
}

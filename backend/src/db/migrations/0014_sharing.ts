import type { Knex } from 'knex';

// Phase 11: personal contacts with follow-ups, meeting notes with agenda and decisions, and sharing notes with chosen people.
export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_kind_check;
    ALTER TABLE contacts ADD CONSTRAINT contacts_kind_check CHECK (kind IN ('hq','vip','personal'));
    ALTER TABLE contacts
      ADD COLUMN owner_id      uuid REFERENCES users(id) ON DELETE CASCADE,
      ADD COLUMN organisation  text,
      ADD COLUMN tags          text[] NOT NULL DEFAULT '{}',
      ADD COLUMN follow_up_on  date,
      ADD COLUMN follow_up_note text;
    ALTER TABLE contacts ADD CONSTRAINT contacts_personal_owner CHECK (kind <> 'personal' OR owner_id IS NOT NULL);
    CREATE INDEX contacts_personal ON contacts (owner_id, name) WHERE kind = 'personal' AND deleted_at IS NULL;

    ALTER TABLE notes
      ADD COLUMN source     text,
      ADD COLUMN attendees  text,
      ADD COLUMN agenda     text[] NOT NULL DEFAULT '{}',
      ADD COLUMN decisions  text[] NOT NULL DEFAULT '{}',
      ADD COLUMN edited_by  uuid REFERENCES users(id) ON DELETE SET NULL;

    -- A note is private to its owner unless the owner shares it with chosen people. Admins never see it.
    CREATE TABLE note_shares (
      note_id     uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      can_edit    boolean NOT NULL DEFAULT false,
      shared_by   uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (note_id, user_id)
    );
    CREATE INDEX note_shares_user ON note_shares (user_id);
    ALTER TABLE note_shares ENABLE ROW LEVEL SECURITY;
    ALTER TABLE note_shares FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON note_shares USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE note_shares;
    ALTER TABLE notes DROP COLUMN source, DROP COLUMN attendees, DROP COLUMN agenda, DROP COLUMN decisions, DROP COLUMN edited_by;
    DELETE FROM contacts WHERE kind = 'personal';
    ALTER TABLE contacts DROP CONSTRAINT contacts_personal_owner;
    ALTER TABLE contacts DROP COLUMN owner_id, DROP COLUMN organisation, DROP COLUMN tags, DROP COLUMN follow_up_on, DROP COLUMN follow_up_note;
    ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_kind_check;
    ALTER TABLE contacts ADD CONSTRAINT contacts_kind_check CHECK (kind IN ('hq','vip'));
  `);
}

import type { Knex } from 'knex';

// Phase 2: tasks, appointments, notes, directives, reporting calendar, Head Office contacts.
const TABLES = ['tasks', 'task_comments', 'appointments', 'notes', 'directives', 'report_schedules', 'report_occurrences', 'contacts'];

export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE directives (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id),
      org_unit_id   uuid NOT NULL REFERENCES org_units(id),
      created_by    uuid NOT NULL REFERENCES users(id),
      title         text NOT NULL,
      from_name     text NOT NULL,
      due_date      date NOT NULL,
      memo_number   text,
      assignee_id   uuid REFERENCES users(id),
      status        text NOT NULL DEFAULT 'received' CHECK (status IN ('received','assigned','in_progress','done','reported')),
      note          text,
      file_id       uuid REFERENCES files(id),
      completed_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      deleted_at    timestamptz
    );
    CREATE INDEX directives_unit_due ON directives (org_unit_id, due_date) WHERE deleted_at IS NULL;

    CREATE TABLE tasks (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id),
      org_unit_id   uuid REFERENCES org_units(id),
      created_by    uuid NOT NULL REFERENCES users(id),
      assignee_id   uuid NOT NULL REFERENCES users(id),
      is_private    boolean NOT NULL DEFAULT false,
      title         text NOT NULL,
      note          text,
      due_date      date NOT NULL,
      priority      text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
      status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','done','need_help')),
      source_type   text CHECK (source_type IN ('directive','finding','visit','note','message','email')),
      source_id     uuid,
      completed_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      deleted_at    timestamptz
    );
    CREATE INDEX tasks_assignee_due ON tasks (assignee_id, due_date) WHERE deleted_at IS NULL;
    CREATE INDEX tasks_creator ON tasks (created_by) WHERE deleted_at IS NULL;
    CREATE INDEX tasks_source ON tasks (source_type, source_id) WHERE deleted_at IS NULL;

    CREATE TABLE task_comments (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id),
      task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      author_id   uuid NOT NULL REFERENCES users(id),
      body        text,
      file_id     uuid REFERENCES files(id),
      new_status  text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX task_comments_task ON task_comments (task_id, created_at);

    CREATE TABLE appointments (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id           uuid NOT NULL REFERENCES banks(id),
      owner_id          uuid NOT NULL REFERENCES users(id),
      title             text NOT NULL,
      type              text NOT NULL DEFAULT 'work' CHECK (type IN ('work','personal')),
      starts_at         timestamptz NOT NULL,
      ends_at           timestamptz,
      place             text,
      people            text,
      agenda            jsonb NOT NULL DEFAULT '[]',
      reminder_minutes  int DEFAULT 30,
      external_ref      text,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      deleted_at        timestamptz,
      CHECK (ends_at IS NULL OR ends_at >= starts_at)
    );
    CREATE INDEX appointments_owner_start ON appointments (owner_id, starts_at) WHERE deleted_at IS NULL;

    CREATE TABLE notes (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id),
      owner_id        uuid NOT NULL REFERENCES users(id),
      type            text NOT NULL DEFAULT 'quick' CHECK (type IN ('meeting','quick','idea','personal')),
      title           text,
      body            text NOT NULL,
      tags            text[] NOT NULL DEFAULT '{}',
      pinned          boolean NOT NULL DEFAULT false,
      appointment_id  uuid REFERENCES appointments(id),
      search          tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, '') || ' ' || body)) STORED,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      deleted_at      timestamptz
    );
    CREATE INDEX notes_owner ON notes (owner_id, pinned DESC, updated_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX notes_search ON notes USING gin (search);

    CREATE TABLE report_schedules (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id),
      owner_id     uuid NOT NULL REFERENCES users(id),
      name         text NOT NULL,
      recipient    text,
      repeat       text NOT NULL CHECK (repeat IN ('weekly','monthly','quarterly','once')),
      day          smallint,
      start_date   date NOT NULL DEFAULT current_date,
      is_active    boolean NOT NULL DEFAULT true,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE report_occurrences (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id       uuid NOT NULL REFERENCES banks(id),
      schedule_id   uuid NOT NULL REFERENCES report_schedules(id) ON DELETE CASCADE,
      due_date      date NOT NULL,
      submitted_at  timestamptz NOT NULL DEFAULT now(),
      submitted_by  uuid NOT NULL REFERENCES users(id),
      file_id       uuid REFERENCES files(id),
      UNIQUE (schedule_id, due_date)
    );

    CREATE TABLE contacts (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id         uuid NOT NULL REFERENCES banks(id),
      kind            text NOT NULL CHECK (kind IN ('hq','vip')),
      name            text NOT NULL,
      phone           text NOT NULL,
      title           text,
      department      text,
      email           text,
      note            text,
      consent_at      timestamptz,
      consent_method  text,
      opted_out_at    timestamptz,
      created_by      uuid NOT NULL REFERENCES users(id),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      deleted_at      timestamptz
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
  await knex.raw(`DROP TABLE IF EXISTS contacts, report_occurrences, report_schedules, notes, appointments, task_comments, tasks, directives CASCADE;`);
}

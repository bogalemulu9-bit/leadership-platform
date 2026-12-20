import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 15: projects with a team, milestones, budget, progress updates and their tasks.
export async function up(knex: Knex) {
  // Row-level security would hide every organisation from a migration: act as the platform for this transaction.
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'projects', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE projects (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id      uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name         text NOT NULL,
      goal         text,
      owner_id     uuid NOT NULL REFERENCES users(id),
      org_unit_id  uuid REFERENCES org_units(id) ON DELETE SET NULL,
      status       text NOT NULL DEFAULT 'active' CHECK (status IN ('planned','active','on_hold','done','cancelled')),
      priority     text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
      start_date   date,
      end_date     date,
      budget       numeric(18,2),
      spent        numeric(18,2) NOT NULL DEFAULT 0,
      progress     int,
      created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      deleted_at   timestamptz,
      CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
    );
    CREATE INDEX projects_bank ON projects (bank_id, status) WHERE deleted_at IS NULL;
    ${RLS('projects')}

    CREATE TABLE project_members (
      project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      role        text NOT NULL DEFAULT 'member' CHECK (role IN ('member','viewer')),
      PRIMARY KEY (project_id, user_id)
    );
    CREATE INDEX project_members_user ON project_members (user_id);
    ${RLS('project_members')}

    CREATE TABLE project_milestones (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      title       text NOT NULL,
      due_date    date,
      done_at     timestamptz,
      sort_order  int NOT NULL DEFAULT 0
    );
    ${RLS('project_milestones')}

    CREATE TABLE project_updates (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
      body        text NOT NULL,
      progress    int CHECK (progress BETWEEN 0 AND 100),
      spent_add   numeric(18,2),
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX project_updates_project ON project_updates (project_id, created_at DESC);
    ${RLS('project_updates')}

    ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
    ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check CHECK (source_type IN ('directive','finding','visit','note','message','email','project'));
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    UPDATE tasks SET source_type = NULL, source_id = NULL WHERE source_type = 'project';
    ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
    ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check CHECK (source_type IN ('directive','finding','visit','note','message','email'));
    DROP TABLE project_updates, project_milestones, project_members, projects;
    DELETE FROM bank_modules WHERE module_key = 'projects';
  `);
}

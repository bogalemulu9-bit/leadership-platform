import type { Knex } from 'knex';

const RLS = (t: string) => `
  ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${t} USING (app_bank_ok(bank_id)) WITH CHECK (app_bank_ok(bank_id));`;

// Phase 22: the knowledge base. Questions and answers, how-to guides and lessons learned written by staff,
// reviewed by a head or the admin when the organisation wants it, searchable, with "was this helpful".
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    INSERT INTO bank_modules (bank_id, module_key, enabled) SELECT id, 'knowledge', true FROM banks ON CONFLICT DO NOTHING;

    CREATE TABLE kb_settings (
      bank_id         uuid PRIMARY KEY REFERENCES banks(id) ON DELETE CASCADE,
      write_by        text NOT NULL DEFAULT 'everyone' CHECK (write_by IN ('everyone','heads','admin')),
      review_required boolean NOT NULL DEFAULT true,
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    ${RLS('kb_settings')}

    CREATE TABLE kb_topics (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id     uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      name        text NOT NULL,
      description text,
      active      boolean NOT NULL DEFAULT true,
      sort_order  int NOT NULL DEFAULT 0,
      archived_at timestamptz
    );
    CREATE UNIQUE INDEX kb_topics_name ON kb_topics (bank_id, lower(name)) WHERE archived_at IS NULL;
    ${RLS('kb_topics')}

    CREATE TABLE kb_articles (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bank_id        uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      topic_id       uuid NOT NULL REFERENCES kb_topics(id),
      kind           text NOT NULL DEFAULT 'answer' CHECK (kind IN ('answer','guide','lesson')),
      title          text NOT NULL,
      body           text NOT NULL,
      tags           text[] NOT NULL DEFAULT '{}',
      status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
      org_unit_id    uuid REFERENCES org_units(id) ON DELETE SET NULL,
      author_id      uuid NOT NULL REFERENCES users(id),
      reviewed_by    uuid REFERENCES users(id) ON DELETE SET NULL,
      review_comment text,
      views          int NOT NULL DEFAULT 0,
      helpful        int NOT NULL DEFAULT 0,
      not_helpful    int NOT NULL DEFAULT 0,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      published_at   timestamptz
    );
    CREATE INDEX kb_articles_bank ON kb_articles (bank_id, status, updated_at DESC);
    ${RLS('kb_articles')}

    CREATE TABLE kb_feedback (
      bank_id    uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      article_id uuid NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
      user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      helpful    boolean NOT NULL,
      viewed_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (article_id, user_id)
    );
    ${RLS('kb_feedback')}

    CREATE TABLE kb_views (
      bank_id    uuid NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      article_id uuid NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
      user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (article_id, user_id)
    );
    ${RLS('kb_views')}
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DROP TABLE kb_views, kb_feedback, kb_articles, kb_topics, kb_settings;
    DELETE FROM bank_modules WHERE module_key = 'knowledge';
  `);
}

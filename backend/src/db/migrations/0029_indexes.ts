import type { Knex } from 'knex';

// Performance indexes identified in the v3.2 review.
export async function up(knex: Knex) {
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS kpi_values_unit_period   ON kpi_values (org_unit_id, period_date);
    CREATE INDEX IF NOT EXISTS device_tokens_user       ON device_tokens (user_id);
    CREATE INDEX IF NOT EXISTS audit_log_entity         ON audit_log (bank_id, entity, entity_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS contacts_bank_kind       ON contacts (bank_id, kind) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS label_requests_bank_status ON label_requests (bank_id, status);
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP INDEX IF EXISTS kpi_values_unit_period;
    DROP INDEX IF EXISTS device_tokens_user;
    DROP INDEX IF EXISTS audit_log_entity;
    DROP INDEX IF EXISTS contacts_bank_kind;
    DROP INDEX IF EXISTS label_requests_bank_status;
  `);
}

import type { Knex } from 'knex';

// Phase 19: the Super Admin controls every module's content per organisation.
// Modules get their own name and description per organisation; list items (case types, leave types, request types,
// categories, KPIs) get a description and can be removed. A removed item that is in use is archived: hidden
// everywhere, kept for the records that use it, and its name can be used again.
const LISTS = ['visitor_case_types', 'leave_types', 'expense_categories', 'asset_categories', 'approval_types', 'kpi_definitions'];

export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    ALTER TABLE bank_modules ADD COLUMN label text, ADD COLUMN description text;
    ALTER TABLE visitor_case_types ADD COLUMN description text;
    ALTER TABLE leave_types ADD COLUMN description text;
    ALTER TABLE expense_categories ADD COLUMN description text;
    ALTER TABLE asset_categories ADD COLUMN description text;
    ${LISTS.map((t) => `ALTER TABLE ${t} ADD COLUMN archived_at timestamptz;`).join('\n')}

    DROP INDEX visitor_case_types_name;
    CREATE UNIQUE INDEX visitor_case_types_name ON visitor_case_types (bank_id, lower(name)) WHERE archived_at IS NULL;
    DROP INDEX leave_types_name;
    CREATE UNIQUE INDEX leave_types_name ON leave_types (bank_id, lower(name)) WHERE archived_at IS NULL;
    DROP INDEX expense_categories_name;
    CREATE UNIQUE INDEX expense_categories_name ON expense_categories (bank_id, lower(name)) WHERE archived_at IS NULL;
    DROP INDEX asset_categories_name;
    CREATE UNIQUE INDEX asset_categories_name ON asset_categories (bank_id, lower(name)) WHERE archived_at IS NULL;
    DROP INDEX approval_types_name;
    CREATE UNIQUE INDEX approval_types_name ON approval_types (bank_id, lower(name)) WHERE archived_at IS NULL;
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  for (const t of LISTS) await knex(t).whereNotNull('archived_at').del();
  await knex.raw(`
    ALTER TABLE bank_modules DROP COLUMN label, DROP COLUMN description;
    ALTER TABLE visitor_case_types DROP COLUMN description;
    ALTER TABLE leave_types DROP COLUMN description;
    ALTER TABLE expense_categories DROP COLUMN description;
    ALTER TABLE asset_categories DROP COLUMN description;
    ${LISTS.map((t) => `ALTER TABLE ${t} DROP COLUMN archived_at;`).join('\n')}
  `);
}

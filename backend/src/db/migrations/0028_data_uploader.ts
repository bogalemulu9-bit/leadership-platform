import type { Knex } from 'knex';

// Phase 28: Data Uploader role.
// A bank/org admin can create users with this role to upload data files (branch performance, etc.)
// on behalf of the organisation. The Super Admin or Bank Admin controls which upload modules are allowed.
export async function up(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    -- Allow 'data_uploader' as a valid role key
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_key_check;
    ALTER TABLE users ADD CONSTRAINT users_role_key_check CHECK (
      role_key = ANY (ARRAY[
        'super_admin','bank_admin','regional_director','area_manager','area_officer',
        'branch_manager','branch_supervisor','branch_officer','assistant','reception',
        'data_uploader'
      ])
    );

    -- Which upload modules data_uploader accounts in this bank may access.
    -- Default: 'dashboard' (weekly branch performance file).
    ALTER TABLE banks ADD COLUMN IF NOT EXISTS upload_modules text[] NOT NULL DEFAULT '{dashboard}';
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`SELECT set_config('app.is_platform', 'on', true)`);
  await knex.raw(`
    DELETE FROM users WHERE role_key = 'data_uploader';
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_key_check;
    ALTER TABLE users ADD CONSTRAINT users_role_key_check CHECK (
      role_key = ANY (ARRAY[
        'super_admin','bank_admin','regional_director','area_manager','area_officer',
        'branch_manager','branch_supervisor','branch_officer','assistant','reception'
      ])
    );
    ALTER TABLE banks DROP COLUMN IF EXISTS upload_modules;
  `);
}

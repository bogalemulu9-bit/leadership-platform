import type { Knex } from 'knex';

// The app language each person chose (English or Amharic). Follows them to every phone.
export async function up(knex: Knex) {
  await knex.raw(`ALTER TABLE user_settings ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language IN ('en','am'))`);
}
export async function down(knex: Knex) {
  await knex.raw(`ALTER TABLE user_settings DROP COLUMN language`);
}

import type { Knex } from 'knex';

// The calendar each person reads dates in: Gregorian, Ethiopian (ዓ.ም), or both side by side.
export async function up(knex: Knex) {
  await knex.raw(`ALTER TABLE user_settings ADD COLUMN calendar text NOT NULL DEFAULT 'gregorian' CHECK (calendar IN ('gregorian','ethiopian','both'))`);
}
export async function down(knex: Knex) {
  await knex.raw(`ALTER TABLE user_settings DROP COLUMN calendar`);
}

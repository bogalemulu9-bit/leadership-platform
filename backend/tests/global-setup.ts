import pg from 'pg';

// Start every test run from an empty database.
export default async function () {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://blp:blp@localhost:5432/blp_test?host=/tmp';
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.end();
}

import { db } from '../db/knex';
import { migrateLatest } from '../db/migrate';

migrateLatest()
  .then((log) => {
    console.log(log.length ? `Applied: ${log.join(', ')}` : 'Database is up to date');
    return db.destroy();
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

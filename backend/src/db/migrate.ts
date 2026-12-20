import { db } from './knex';
import * as m0001 from './migrations/0001_foundation';
import * as m0002 from './migrations/0002_daily_work';
import * as m0003 from './migrations/0003_letters';
import * as m0004 from './migrations/0004_branches';
import * as m0005 from './migrations/0005_communication';
import * as m0006 from './migrations/0006_pilot';
import * as m0007 from './migrations/0007_push_ai';
import * as m0008 from './migrations/0008_language';
import * as m0009 from './migrations/0009_calendar';
import * as m0010 from './migrations/0010_offline';
import * as m0011 from './migrations/0011_microsoft';
import * as m0012 from './migrations/0012_organizations';
import * as m0013 from './migrations/0013_visitors';
import * as m0014 from './migrations/0014_sharing';
import * as m0015 from './migrations/0015_ai';
import * as m0016 from './migrations/0016_people';
import * as m0017 from './migrations/0017_repair';
import * as m0018 from './migrations/0018_performance';
import * as m0019 from './migrations/0019_projects';
import * as m0020 from './migrations/0020_approvals';
import * as m0021 from './migrations/0021_budget';
import * as m0022 from './migrations/0022_assets';
import * as m0023 from './migrations/0023_controls';
import * as m0024 from './migrations/0024_documents';
import * as m0025 from './migrations/0025_complaints';
import * as m0026 from './migrations/0026_knowledge';
import * as m0027 from './migrations/0027_guide';
import * as m0028 from './migrations/0028_data_uploader';
import * as m0029 from './migrations/0029_indexes';
import * as m0030 from './migrations/0030_refresh_token_rls';

// Migrations are listed here (not read from disk) so they work in the bundled build too.
const migrations: Record<string, { up: any; down: any }> = {
  '0001_foundation': m0001,
  '0002_daily_work': m0002,
  '0003_letters': m0003,
  '0004_branches': m0004,
  '0005_communication': m0005,
  '0006_pilot': m0006,
  '0007_push_ai': m0007,
  '0008_language': m0008,
  '0009_calendar': m0009,
  '0010_offline': m0010,
  '0011_microsoft': m0011,
  '0012_organizations': m0012,
  '0013_visitors': m0013,
  '0014_sharing': m0014,
  '0015_ai': m0015,
  '0016_people': m0016,
  '0017_repair': m0017,
  '0018_performance': m0018,
  '0019_projects': m0019,
  '0020_approvals': m0020,
  '0021_budget': m0021,
  '0022_assets': m0022,
  '0023_controls': m0023,
  '0024_documents': m0024,
  '0025_complaints': m0025,
  '0026_knowledge': m0026,
  '0027_guide': m0027,
  '0028_data_uploader': m0028,
  '0029_indexes': m0029,
  '0030_refresh_token_rls': m0030,
};

export const migrationSource = {
  getMigrations: async () => Object.keys(migrations).sort(),
  getMigrationName: (name: string) => name,
  getMigration: async (name: string) => migrations[name],
};

export async function migrateLatest() {
  const [, log] = await db.migrate.latest({ migrationSource });
  return log as string[];
}

import { runSeed } from '../db/seed';

runSeed(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});

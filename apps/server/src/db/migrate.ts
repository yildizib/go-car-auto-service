import { runMigrations } from './migrator.js';

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error('MIGRATION_DATABASE_URL is required');
  process.exit(1);
}
await runMigrations(url);
console.log('migrations applied');

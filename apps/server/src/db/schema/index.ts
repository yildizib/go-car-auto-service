// Every tenant-scoped table must enable and FORCE row-level security in a migration;
// test/db/rls-guard.int.test.ts enforces that.
export * from './identity.js';
export * from './audit.js';
export * from './permissions-catalog.js';
export * from './front-desk.js';
export * from './templates.js';
export * from './operations.js';
export * from './media.js';
export * from './amendments.js';
export * from './intake.js';

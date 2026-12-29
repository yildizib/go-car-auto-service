import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { runMigrations } from '../../src/db/migrator.js';

const ROLES_SQL = resolve(import.meta.dirname, '../../../../infra/postgres/roles.sql');
const OWNER_PASSWORD = 'owner-test';
const APP_PASSWORD = 'app-test';

export interface TestPostgres {
  ownerUrl: string;
  appUrl: string;
  stop(): Promise<void>;
}

export async function startPostgres(): Promise<TestPostgres> {
  const container = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase('goelectric')
    .withUsername('postgres')
    .withPassword('postgres')
    .withCopyContentToContainer([
      { content: readFileSync(ROLES_SQL, 'utf8'), target: '/tmp/roles.sql' },
    ])
    .start();

  const result = await container.exec([
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'postgres',
    '-d',
    'goelectric',
    '-v',
    `owner_password=${OWNER_PASSWORD}`,
    '-v',
    `app_password=${APP_PASSWORD}`,
    '-f',
    '/tmp/roles.sql',
  ]);
  if (result.exitCode !== 0) {
    throw new Error(`roles.sql failed: ${result.output}`);
  }

  const host = container.getHost();
  const port = container.getPort();
  const ownerUrl = `postgres://ge_owner:${OWNER_PASSWORD}@${host}:${port}/goelectric`;
  const appUrl = `postgres://ge_app:${APP_PASSWORD}@${host}:${port}/goelectric`;
  await runMigrations(ownerUrl);

  return { ownerUrl, appUrl, stop: async () => void (await container.stop()) };
}

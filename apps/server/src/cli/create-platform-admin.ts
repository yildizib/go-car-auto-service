import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { MIN_PASSWORD_LENGTH } from '@ge/contracts';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env.js';
import { createDb } from '../db/client.js';
import { appUser, auditEvent, platformAdmin } from '../db/schema/index.js';
import { TxRunner } from '../db/tx/tx-runner.js';
import { hashPassword } from '../security/passwords.js';
import { sealSecret } from '../security/secret-box.js';
import { encodeBase32, generateTotpSecret, otpauthUri } from '../security/totp.js';

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

/** Reads one line without echo when stdin is a terminal; otherwise from the pipe. */
async function readPassword(): Promise<string> {
  if (process.stdin.isTTY) {
    process.stderr.write('Password: ');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    return new Promise((resolve) => {
      let value = '';
      process.stdin.on('data', function onData(chunk: Buffer) {
        for (const ch of chunk.toString('utf8')) {
          if (ch === '\r' || ch === '\n') {
            process.stdin.setRawMode(false);
            process.stdin.off('data', onData);
            process.stdin.pause();
            process.stderr.write('\n');
            resolve(value);
            return;
          }
          if (ch === '\u0003') process.exit(130);
          if (ch === '\u007f') value = value.slice(0, -1);
          else value += ch;
        }
      });
    });
  }
  const rl = createInterface({ input: process.stdin });
  const [line] = await (async () => {
    const lines: string[] = [];
    for await (const l of rl) {
      lines.push(l);
      break;
    }
    return lines;
  })();
  rl.close();
  return line ?? '';
}

const { values } = parseArgs({ options: { login: { type: 'string' } } });
const loginName = values.login?.trim();
if (!loginName) fail('usage: create-platform-admin --login <name>   (password is read from stdin)');

const password = await readPassword();
if (password.length < MIN_PASSWORD_LENGTH) {
  fail(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
const runner = new TxRunner(db);
const secret = generateTotpSecret();

try {
  const created = await runner.platform({ userId: null, requestId: randomUUID() }, async (tx) => {
    const existing = await tx
      .select({ id: appUser.id })
      .from(appUser)
      .where(sql`lower(${appUser.loginName}) = lower(${loginName})`);
    if (existing.length > 0) return false;
    const [user] = await tx
      .insert(appUser)
      .values({ loginName: loginName!, passwordHash: await hashPassword(password) })
      .returning({ id: appUser.id });
    await tx.insert(platformAdmin).values({
      userId: user!.id,
      totpSecretEnc: sealSecret(secret, env.TOTP_ENCRYPTION_KEY),
    });
    await tx.insert(auditEvent).values({
      action: 'platform.admin.created',
      actorUserId: user!.id,
      subjectType: 'platform_admin',
      subjectId: user!.id,
    });
    return true;
  });
  if (!created) fail('login already exists');
  process.stdout.write(
    [
      `Platform admin "${loginName}" created.`,
      'Add this to an authenticator app now; it is shown only once:',
      otpauthUri(secret, loginName!),
      `Secret (base32): ${encodeBase32(secret)}`,
      '',
    ].join('\n'),
  );
} finally {
  await pool.end();
}

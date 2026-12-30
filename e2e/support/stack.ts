import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export interface PlatformAdmin {
  loginName: string;
  password: string;
  secret: string;
}

/** Creates a throwaway platform admin through the production CLI inside the running stack. */
export function createPlatformAdmin(): PlatformAdmin {
  const suffix = randomBytes(4).toString('hex');
  const loginName = `e2e-root-${suffix}`;
  const password = `Pw-${randomBytes(9).toString('base64url')}`;
  const output = execFileSync(
    'docker',
    [
      'compose',
      'run',
      '--rm',
      '--no-deps', // the stack is up; re-creating `migrate` races with parallel workers
      '-T',
      'api',
      'node',
      'dist/cli/create-platform-admin.js',
      '--login',
      loginName,
    ],
    { input: password, encoding: 'utf8' },
  );
  const secret = /Secret \(base32\):\s*([A-Z2-7]+)/u.exec(output)?.[1];
  if (!secret) throw new Error('The CLI output did not contain a TOTP secret');
  return { loginName, password, secret };
}

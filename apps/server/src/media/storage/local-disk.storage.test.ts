import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildStorageKey } from '../keys.js';
import { LocalDiskStorage } from './local-disk.storage.js';

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

describe('LocalDiskStorage', () => {
  let root: string;
  let storage: LocalDiskStorage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ge-media-'));
    storage = new LocalDiskStorage(root);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('stores and reads back bytes in nested directories without leaving temp files', async () => {
    const key = buildStorageKey('t1', 'a1', new Date('2027-01-04T10:00:00Z'));
    expect(key).toBe('t1/2027/01/a1');
    await storage.put(key, Buffer.from('hello'), 'image/png');
    const got = await storage.get(key);
    expect(got.size).toBe(5);
    expect((await readAll(got.stream)).toString()).toBe('hello');
    expect(await readdir(join(root, 't1/2027/01'))).toEqual(['a1']);
  });

  it('removes a file and tolerates a second removal', async () => {
    await storage.put('t/x', Buffer.from('1'), 'image/png');
    await storage.remove('t/x');
    await expect(storage.remove('t/x')).resolves.toBeUndefined();
    await expect(storage.get('t/x')).rejects.toThrow();
  });

  it.each(['../x', 'a/../../x', '/etc/passwd', 'a\\b', 'a\0b', '', 'a//b'])(
    'rejects the unsafe key %j',
    async (key) => {
      await expect(storage.put(key, Buffer.from('1'), 'image/png')).rejects.toThrow(/storage key/);
      await expect(storage.get(key)).rejects.toThrow(/storage key/);
      await expect(storage.remove(key)).rejects.toThrow(/storage key/);
    },
  );
});

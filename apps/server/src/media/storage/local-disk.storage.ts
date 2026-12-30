import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { StoragePort } from './storage.port.js';

/** Stores files under one root directory (the bind-mounted media disk). */
export class LocalDiskStorage implements StoragePort {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** The mime type is stored in the database; the disk keeps raw bytes only. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- part of the StoragePort signature
  async put(key: string, data: Buffer, _mime: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, data, { flag: 'wx' });
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async get(key: string): Promise<{ stream: Readable; size: number }> {
    const target = this.pathFor(key);
    const info = await stat(target);
    return { stream: createReadStream(target), size: info.size };
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  private pathFor(key: string): string {
    const segments = key.split('/');
    const unsafe =
      key === '' ||
      key.includes('\0') ||
      key.includes('\\') ||
      segments.some((s) => s === '' || s === '.' || s === '..');
    if (unsafe) throw new Error('Invalid storage key');
    const target = resolve(join(this.root, key));
    if (!target.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return target;
  }
}

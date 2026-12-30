import { Readable } from 'node:stream';
import type { StoragePort } from './storage.port.js';

/** Test double: keeps bytes in memory. */
export class MemoryStorage implements StoragePort {
  readonly files = new Map<string, Buffer>();

  put(key: string, data: Buffer): Promise<void> {
    this.files.set(key, Buffer.from(data));
    return Promise.resolve();
  }

  get(key: string): Promise<{ stream: Readable; size: number }> {
    const data = this.files.get(key);
    if (!data) return Promise.reject(new Error('Not found'));
    return Promise.resolve({ stream: Readable.from([data]), size: data.length });
  }

  remove(key: string): Promise<void> {
    this.files.delete(key);
    return Promise.resolve();
  }
}

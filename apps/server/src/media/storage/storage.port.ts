import type { Readable } from 'node:stream';

/** Where media bytes live. The first adapter is the mounted disk; callers never see paths. */
export interface StoragePort {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<{ stream: Readable; size: number }>;
  /** Removing a missing key is not an error. */
  remove(key: string): Promise<void>;
}

export const STORAGE_PORT = Symbol('STORAGE_PORT');

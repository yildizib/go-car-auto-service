import { constants } from "node:fs";
import { access, lstat, open, readdir, unlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { MediaStorage } from "../../../ports/media/media-storage";

const keyPattern = /^[a-f0-9]{64}$/;
const failure = () => new Error("Private media storage unavailable");

/** Use the same externally mounted private directory on every API instance. */
export class PrivateFilesystem implements MediaStorage {
  private constructor(private readonly root: string) {}

  static async fromEnvironment(
    env: NodeJS.ProcessEnv,
  ): Promise<PrivateFilesystem> {
    const root = env.MEDIA_ROOT;
    if (!root || !isAbsolute(root)) throw failure();
    try {
      const stat = await lstat(root);
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        (stat.mode & 0o007) !== 0
      )
        throw failure();
      await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
      return new PrivateFilesystem(root);
    } catch {
      throw failure();
    }
  }

  private path(key: string): string {
    if (!keyPattern.test(key)) throw failure();
    return join(this.root, key);
  }

  private async syncRoot(): Promise<void> {
    const directory = await open(
      this.root,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    const path = this.path(key);
    let created = false;
    let complete = false;
    try {
      const file = await open(
        path,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      created = true;
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await this.syncRoot();
      complete = true;
    } catch {
      if (created && !complete) await unlink(path).catch(() => undefined);
      throw failure();
    }
  }

  async read(key: string): Promise<Buffer> {
    try {
      const file = await open(
        this.path(key),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > 10 * 1024 * 1024) throw failure();
        const bytes = Buffer.alloc(stat.size + 1);
        let count = 0;
        while (count < bytes.length) {
          const chunk = await file.read(
            bytes,
            count,
            bytes.length - count,
            null,
          );
          if (chunk.bytesRead === 0) break;
          count += chunk.bytesRead;
        }
        if (count !== stat.size) throw failure();
        return bytes.subarray(0, count);
      } finally {
        await file.close();
      }
    } catch {
      throw failure();
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await unlink(this.path(key));
      await this.syncRoot();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw failure();
    }
  }

  async modifiedAt(key: string): Promise<Date | null> {
    try {
      const stat = await lstat(this.path(key));
      return stat.isFile() ? stat.mtime : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw failure();
    }
  }

  async list(): Promise<ReadonlyArray<{ key: string; modifiedAt: Date }>> {
    try {
      const files = await readdir(this.root, { withFileTypes: true });
      const result: Array<{ key: string; modifiedAt: Date }> = [];
      for (const file of files) {
        if (!file.isFile() || !keyPattern.test(file.name)) continue;
        try {
          const stat = await lstat(this.path(file.name));
          if (stat.isFile())
            result.push({ key: file.name, modifiedAt: stat.mtime });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
      }
      return result;
    } catch {
      throw failure();
    }
  }
}

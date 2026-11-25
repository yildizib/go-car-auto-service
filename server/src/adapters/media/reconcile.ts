import { createPool } from "../persistence/create-pool";
import { PrivateFilesystem } from "../persistence/media/private-filesystem";
import { PostgresMediaWorker } from "../persistence/media/postgres-media-worker";
import { MediaReconciler } from "../../application/media/media-service";

async function main(): Promise<void> {
  const url = process.env.MEDIA_WORKER_DATABASE_URL;
  if (!url) throw new Error("Media worker database connection required");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid media worker database connection");
  }
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    !parsed.username ||
    parsed.pathname.length < 2
  )
    throw new Error("Invalid media worker database connection");
  const storage = await PrivateFilesystem.fromEnvironment(process.env);
  const pool = createPool(url);
  try {
    const worker = new PostgresMediaWorker(pool);
    // Fail closed even when there are no old files: verify the restricted role,
    // database connection and reference function without changing stored data.
    await worker.withKeyLock("0".repeat(64), (referenced) => referenced());
    const result = await new MediaReconciler(storage, worker).removeOrphans();
    // Counts only: never log keys, media content, tenant IDs, or mount paths.
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main().catch(() => {
  console.error("Media reconciliation failed");
  process.exitCode = 1;
});

import { PrivateFilesystem } from "../persistence/media/private-filesystem";
import { createWorkerSource } from "../persistence/orm/runtime-sources";
import { OrmMediaWorker } from "../persistence/media/orm-media-worker";
import { MediaReconciler } from "../../application/media/media-service";

export type WorkerConfig = { url: string; role: string };
type WorkerSource = Awaited<ReturnType<typeof createWorkerSource>>;
type ReconcileResult = { removed: number; failed: number };
export type ReconcileDependencies = {
  createSource: typeof createWorkerSource;
  storageFromEnvironment: typeof PrivateFilesystem.fromEnvironment;
  run: (
    storage: PrivateFilesystem,
    source: WorkerSource,
  ) => Promise<ReconcileResult>;
};

export function readWorkerConfig(
  env: NodeJS.ProcessEnv = process.env,
): WorkerConfig {
  const url = env.MEDIA_WORKER_DATABASE_URL;
  const role = env.MEDIA_WORKER_DB_ROLE ?? "go_electric_media_worker";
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
    !parsed.password ||
    parsed.pathname.length < 2 ||
    parsed.search ||
    !/^[a-z][a-z0-9_]{0,62}$/.test(role) ||
    decodeURIComponent(parsed.username) !== role
  )
    throw new Error("Invalid media worker database connection");
  return { url, role };
}

export async function reconcile(
  env: NodeJS.ProcessEnv = process.env,
  dependencies: ReconcileDependencies = {
    createSource: createWorkerSource,
    storageFromEnvironment: PrivateFilesystem.fromEnvironment,
    run: async (storage, source) => {
      const worker = new OrmMediaWorker(source);
      // Fail closed even when there are no old files: verify the restricted role,
      // database connection and reference function without changing stored data.
      await worker.withKeyLock("0".repeat(64), (referenced) => referenced());
      return new MediaReconciler(storage, worker).removeOrphans();
    },
  },
): Promise<ReconcileResult> {
  const { url, role } = readWorkerConfig(env);
  const storage = await dependencies.storageFromEnvironment(env);
  const source = await dependencies.createSource(url, role);
  try {
    return await dependencies.run(storage, source);
  } finally {
    if (source.dataSource.isInitialized) await source.dataSource.destroy();
  }
}

if (require.main === module)
  void reconcile()
    .then((result) => {
      // Counts only: never log keys, media content, tenant IDs, or mount paths.
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (result.failed > 0) process.exitCode = 1;
    })
    .catch(() => {
      console.error("Media reconciliation failed");
      process.exitCode = 1;
    });

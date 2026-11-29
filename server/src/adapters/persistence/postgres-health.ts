import { DatabaseHealth } from "../../ports/database-health";
import { ScopedDataSource } from "./orm/runtime-sources";
import { isSourcePoisoned, poisonSource } from "./orm/source-health";
export class PostgresHealth implements DatabaseHealth {
  constructor(private readonly source: ScopedDataSource<"tenant">) {}
  async isReady(): Promise<boolean> {
    if (isSourcePoisoned(this.source.dataSource)) return false;
    let runner;
    let ready = false;
    try {
      runner = this.source.dataSource.createQueryRunner();
      await runner.connect();
      await runner.query("SELECT 1");
      ready = !isSourcePoisoned(this.source.dataSource);
    } catch {
      ready = false;
    } finally {
      if (runner)
        try {
          await runner.release();
        } catch {
          poisonSource(this.source.dataSource);
          ready = false;
        }
    }
    return ready && !isSourcePoisoned(this.source.dataSource);
  }
}

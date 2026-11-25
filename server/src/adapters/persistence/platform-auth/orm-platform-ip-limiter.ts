import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { In } from "typeorm";
import { PlatformAuthRateLimitEntity } from "../orm/platform-auth-rate-limit.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  withPlatformScope,
  getPlatformRepository,
  consumePlatformRateWindow,
} from "./orm-platform-scope";

export class OrmPlatformIpLimiter {
  constructor(
    private readonly source: ScopedDataSource<"platform">,
    private readonly role: string,
    private readonly key: Buffer,
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (key.length !== 32)
      throw new Error("Invalid platform limiter configuration");
  }
  async consume(address: string, requestId: string): Promise<boolean> {
    const normalized =
      address.startsWith("::ffff:") && isIP(address.slice(7)) === 4
        ? address.slice(7)
        : address;
    if (!isIP(normalized)) throw new Error("Invalid limiter context");
    const fingerprint = createHmac("sha256", this.key)
      .update(normalized)
      .digest("hex");
    return withPlatformScope(
      this.source,
      this.role,
      requestId,
      "platform.auth.rate_limit",
      this.clock,
      async (manager, actor, now) => {
        const repo = getPlatformRepository(
          manager,
          PlatformAuthRateLimitEntity,
        );
        const expired = await getPlatformRepository(
          manager,
          PlatformAuthRateLimitEntity,
        )
          .createQueryBuilder("r")
          .select(["r.id"])
          .where("r.window_started_at < :cutoff", {
            cutoff: new Date(now.getTime() - 120000),
          })
          .orderBy("r.window_started_at")
          .limit(100)
          .setLock("pessimistic_write")
          .setOnLocked("skip_locked")
          .getMany();
        if (expired.length)
          await repo.delete({ id: In(expired.map((row) => row.id)) });
        return consumePlatformRateWindow(manager, fingerprint, now, actor);
      },
    );
  }
}

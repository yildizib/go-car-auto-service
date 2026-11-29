import { Pool } from "pg";
import { StaffAuthAudit } from "../../../src/ports/staff-auth/store";

// Caller is the trusted auth service; actor IDs never come from HTTP payloads.
export class PgStaffAuthAudit implements StaffAuthAudit {
  constructor(
    private readonly pool: Pool,
    private readonly systemActorId: string,
  ) {}
  async record(
    action: "auth.success" | "auth.failure",
    actorId: string | null,
    requestId: string,
  ): Promise<void> {
    if (action === "auth.success" && !actorId)
      throw new Error("Verified actor required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.event_time',$1,true)", [
        new Date().toISOString(),
      ]);
      await client.query("SELECT record_authentication_event($1,NULL,$2,$3)", [
        actorId ?? this.systemActorId,
        action,
        requestId,
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release(true);
    }
  }
}

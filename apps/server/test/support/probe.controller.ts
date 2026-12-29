import { Controller, Get, Module, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  CurrentActor,
  RequireActiveLocation,
  RequirePermissions,
  Tx,
  type Actor,
} from '../../src/auth/staff/index.js';
import type { Tx as Transaction } from '../../src/db/tx/tx-runner.js';

/** Test-only routes that exercise the guard, the policies and the request transaction. */
@Controller('probe')
class ProbeController {
  @Get('read')
  @RequirePermissions('user.manage')
  async read(@CurrentActor() actor: Actor, @Tx() tx: Transaction) {
    const result = await tx.execute<{ n: number }>(sql`select count(*)::int as n from location`);
    return {
      tenantId: actor.tenantId,
      permissions: [...actor.permissions].sort(),
      locationCount: result.rows[0]?.n,
    };
  }

  @Post('location-write')
  @RequireActiveLocation()
  write(@CurrentActor() actor: Actor) {
    return { locationId: actor.activeLocationId };
  }
}

@Module({ controllers: [ProbeController] })
export class ProbeModule {}

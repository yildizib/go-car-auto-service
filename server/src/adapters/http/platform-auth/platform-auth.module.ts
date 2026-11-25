import { DynamicModule, Module } from "@nestjs/common";
import { Pool } from "pg";
import { PlatformAuth } from "../../../application/platform-auth/platform-auth";
import { PlatformIpLimiter } from "../../persistence/platform-auth/platform-ip-limiter";
import {
  PLATFORM_IP_LIMITER,
  PLATFORM_TRUSTED_PROXIES,
  TrustedPlatformProxies,
  PlatformRateGuard,
} from "./platform-rate.guard";
import { PostgresPlatformAuth } from "../../persistence/platform-auth/platform-auth";
import {
  PLATFORM_AUTH,
  PlatformAuthController,
} from "./platform-auth.controller";

@Module({})
export class PlatformAuthModule {
  /** Caller supplies a dedicated platform-auth pool, expected DB role and 32-byte key. */
  static register(
    pool: Pool,
    role: string,
    key: Buffer,
    rateKey: Buffer,
    trustedProxies: string,
  ): DynamicModule {
    return {
      module: PlatformAuthModule,
      controllers: [PlatformAuthController],
      providers: [
        {
          provide: PLATFORM_IP_LIMITER,
          useFactory: () => new PlatformIpLimiter(pool, role, rateKey),
        },
        {
          provide: PLATFORM_TRUSTED_PROXIES,
          useValue: new TrustedPlatformProxies(trustedProxies),
        },
        PlatformRateGuard,
        {
          provide: PLATFORM_AUTH,
          useFactory: () =>
            new PlatformAuth(new PostgresPlatformAuth(pool, role), key),
        },
      ],
    };
  }
}

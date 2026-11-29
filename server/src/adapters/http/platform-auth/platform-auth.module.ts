import { DynamicModule, Module } from "@nestjs/common";
import { PlatformAuth } from "../../../application/platform-auth/platform-auth";
import {
  PLATFORM_IP_LIMITER,
  PLATFORM_TRUSTED_PROXIES,
  PlatformIpLimiterPort,
  TrustedPlatformProxies,
  PlatformRateGuard,
} from "./platform-rate.guard";
import {
  PLATFORM_AUTH,
  PlatformAuthController,
} from "./platform-auth.controller";

@Module({})
export class PlatformAuthModule {
  /** Runtime wiring supplies only scoped adapter ports. */
  static register(
    auth: PlatformAuth,
    limiter: PlatformIpLimiterPort,
    trustedProxies: string,
  ): DynamicModule {
    return {
      module: PlatformAuthModule,
      controllers: [PlatformAuthController],
      providers: [
        {
          provide: PLATFORM_IP_LIMITER,
          useValue: limiter,
        },
        {
          provide: PLATFORM_TRUSTED_PROXIES,
          useValue: new TrustedPlatformProxies(trustedProxies),
        },
        PlatformRateGuard,
        {
          provide: PLATFORM_AUTH,
          useValue: auth,
        },
      ],
    };
  }
}

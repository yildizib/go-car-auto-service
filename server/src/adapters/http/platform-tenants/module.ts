import { DynamicModule, Module } from "@nestjs/common";
import { PlatformTenantsService } from "../../../application/platform-tenants/service";
import { PLATFORM_TENANTS, PlatformTenantsController } from "./controller";

/** Register only with a reviewed provisioning-only persistence adapter. */
@Module({})
export class PlatformTenantsModule {
  static register(service: PlatformTenantsService): DynamicModule {
    return {
      module: PlatformTenantsModule,
      controllers: [PlatformTenantsController],
      providers: [{ provide: PLATFORM_TENANTS, useValue: service }],
    };
  }
}

import { DynamicModule, Module } from "@nestjs/common";
import { TenantUsersService } from "../../../application/tenant-users/service";
import { TENANT_USERS, TenantUsersController } from "./controller";

@Module({})
export class TenantUsersModule {
  static register(users: TenantUsersService): DynamicModule {
    return {
      module: TenantUsersModule,
      controllers: [TenantUsersController],
      providers: [{ provide: TENANT_USERS, useValue: users }],
    };
  }
}

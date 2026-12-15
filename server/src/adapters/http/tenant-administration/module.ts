import { DynamicModule, Module } from "@nestjs/common";
import { TenantAdministrationService } from "../../../application/tenant-administration/service";
import {
  RoleTrashController,
  TENANT_ADMINISTRATION,
  TenantAdministrationController,
} from "./controller";

@Module({})
export class TenantAdministrationModule {
  static register(service: TenantAdministrationService): DynamicModule {
    return {
      module: TenantAdministrationModule,
      controllers: [TenantAdministrationController, RoleTrashController],
      providers: [{ provide: TENANT_ADMINISTRATION, useValue: service }],
    };
  }
}

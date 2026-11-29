import { DynamicModule, Module } from "@nestjs/common";
import { StaffContextService } from "../../../application/staff-context/service";
import { STAFF_CONTEXT_SERVICE, StaffContextController } from "./controller";
@Module({})
export class StaffContextModule {
  static register(service: StaffContextService): DynamicModule {
    return {
      module: StaffContextModule,
      controllers: [StaffContextController],
      providers: [{ provide: STAFF_CONTEXT_SERVICE, useValue: service }],
    };
  }
}

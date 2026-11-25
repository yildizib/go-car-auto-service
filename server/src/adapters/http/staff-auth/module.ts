import { DynamicModule, Module } from "@nestjs/common";
import { StaffAuthService } from "../../../application/staff-auth/service";
import { StaffAuthController } from "./controller";
import { STAFF_AUTH_SERVICE } from "./tokens";
import { StaffSignInFilter } from "./sign-in-filter";
@Module({})
export class StaffAuthModule {
  static register(service: StaffAuthService): DynamicModule {
    return {
      module: StaffAuthModule,
      controllers: [StaffAuthController],
      providers: [
        { provide: STAFF_AUTH_SERVICE, useValue: service },
        StaffSignInFilter,
      ],
      exports: [STAFF_AUTH_SERVICE],
    };
  }
}

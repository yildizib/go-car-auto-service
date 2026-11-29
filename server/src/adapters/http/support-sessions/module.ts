import { DynamicModule, Module } from "@nestjs/common";
import { SupportSessionsService } from "../../../application/support-sessions/service";
import { SUPPORT_SESSIONS, SupportSessionsController } from "./controller";

@Module({})
export class SupportSessionsModule {
  static register(service: SupportSessionsService): DynamicModule {
    return {
      module: SupportSessionsModule,
      controllers: [SupportSessionsController],
      providers: [{ provide: SUPPORT_SESSIONS, useValue: service }],
    };
  }
}

import { DynamicModule, Module } from "@nestjs/common";
import { IntakeService } from "../../../application/intake/service";
import { IntakeController } from "./controller";

@Module({})
export class IntakeModule {
  static register(service: IntakeService): DynamicModule {
    return {
      module: IntakeModule,
      controllers: [IntakeController],
      providers: [{ provide: IntakeService, useValue: service }],
    };
  }
}

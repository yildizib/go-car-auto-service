import { DynamicModule, Module } from "@nestjs/common";
import { OperationService } from "../../../application/operations/service";
import { OperationsController } from "./controller";

@Module({})
export class OperationsModule {
  static register(service: OperationService): DynamicModule {
    return {
      module: OperationsModule,
      controllers: [OperationsController],
      providers: [{ provide: OperationService, useValue: service }],
    };
  }
}

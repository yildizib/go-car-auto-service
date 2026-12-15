import { DynamicModule, Module } from "@nestjs/common";
import { OperationService } from "../../../application/operations/service";
import {
  OperationPartTrashController,
  OperationsController,
  OperationTrashController,
} from "./controller";

@Module({})
export class OperationsModule {
  static register(service: OperationService): DynamicModule {
    return {
      module: OperationsModule,
      controllers: [
        OperationsController,
        OperationPartTrashController,
        OperationTrashController,
      ],
      providers: [{ provide: OperationService, useValue: service }],
    };
  }
}

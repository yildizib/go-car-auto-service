import { DynamicModule, Module } from "@nestjs/common";
import { VisitService } from "../../../application/visit/service";
import { VisitController } from "./controller";

@Module({})
export class VisitModule {
  static register(service: VisitService): DynamicModule {
    return {
      module: VisitModule,
      controllers: [VisitController],
      providers: [{ provide: VisitService, useValue: service }],
    };
  }
}

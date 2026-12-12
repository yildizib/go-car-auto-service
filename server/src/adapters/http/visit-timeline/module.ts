import { DynamicModule, Module } from "@nestjs/common";
import { VisitTimelineService } from "../../../application/visit-timeline/service";
import { VisitTimelineController } from "./controller";

@Module({})
export class VisitTimelineModule {
  static register(service: VisitTimelineService): DynamicModule {
    return {
      module: VisitTimelineModule,
      controllers: [VisitTimelineController],
      providers: [{ provide: VisitTimelineService, useValue: service }],
    };
  }
}

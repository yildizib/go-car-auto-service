import { DynamicModule, Module } from "@nestjs/common";
import { VisitMediaAccess } from "../../../application/media/visit-media-upload";
import { VisitMediaController } from "./controller";

@Module({})
export class VisitMediaModule {
  static register(service: VisitMediaAccess): DynamicModule {
    return {
      module: VisitMediaModule,
      controllers: [VisitMediaController],
      providers: [{ provide: VisitMediaAccess, useValue: service }],
    };
  }
}

import { DynamicModule, Module } from "@nestjs/common";
import { TemplateService } from "../../../application/templates/service";
import {
  TemplateController,
  TemplateRevisionTrashController,
} from "./controller";

@Module({})
export class TemplateModule {
  static register(service: TemplateService): DynamicModule {
    return {
      module: TemplateModule,
      controllers: [TemplateController, TemplateRevisionTrashController],
      providers: [{ provide: TemplateService, useValue: service }],
    };
  }
}

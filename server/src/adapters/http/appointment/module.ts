import { DynamicModule, Module } from "@nestjs/common";
import { AppointmentService } from "../../../application/appointment/service";
import {
  AppointmentController,
  AppointmentTrashController,
} from "./controller";
@Module({})
export class AppointmentModule {
  static register(service: AppointmentService): DynamicModule {
    return {
      module: AppointmentModule,
      controllers: [AppointmentController, AppointmentTrashController],
      providers: [{ provide: AppointmentService, useValue: service }],
    };
  }
}

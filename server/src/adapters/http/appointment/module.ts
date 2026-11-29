import { DynamicModule, Module } from "@nestjs/common";
import { AppointmentService } from "../../../application/appointment/service";
import { AppointmentController } from "./controller";
@Module({})
export class AppointmentModule {
  static register(service: AppointmentService): DynamicModule {
    return {
      module: AppointmentModule,
      controllers: [AppointmentController],
      providers: [{ provide: AppointmentService, useValue: service }],
    };
  }
}

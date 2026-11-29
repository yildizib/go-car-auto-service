import { DynamicModule, Module } from "@nestjs/common";
import { VehicleService } from "../../../application/vehicle/service";
import { VehicleController } from "./controller";

@Module({})
export class VehicleModule {
  static register(service: VehicleService): DynamicModule {
    return {
      module: VehicleModule,
      controllers: [VehicleController],
      providers: [{ provide: VehicleService, useValue: service }],
    };
  }
}

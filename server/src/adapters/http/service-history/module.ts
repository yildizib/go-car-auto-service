import { DynamicModule, Module } from "@nestjs/common";
import { ServiceHistoryReader } from "../../../ports/service-history";
import { SERVICE_HISTORY_READER, ServiceHistoryController } from "./controller";

@Module({})
export class ServiceHistoryModule {
  static register(reader: ServiceHistoryReader): DynamicModule {
    return {
      module: ServiceHistoryModule,
      controllers: [ServiceHistoryController],
      providers: [{ provide: SERVICE_HISTORY_READER, useValue: reader }],
    };
  }
}

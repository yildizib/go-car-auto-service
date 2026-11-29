import { DynamicModule, Module } from "@nestjs/common";
import { CustomerService } from "../../../application/customer/service";
import { CustomerController } from "./controller";

@Module({})
export class CustomerModule {
  static register(service: CustomerService): DynamicModule {
    return {
      module: CustomerModule,
      controllers: [CustomerController],
      providers: [{ provide: CustomerService, useValue: service }],
    };
  }
}

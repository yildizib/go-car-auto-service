import { DynamicModule, Module } from "@nestjs/common";
import { CustomerService } from "../../../application/customer/service";
import { CustomerController, CustomerTrashController } from "./controller";

@Module({})
export class CustomerModule {
  static register(service: CustomerService): DynamicModule {
    return {
      module: CustomerModule,
      controllers: [CustomerController, CustomerTrashController],
      providers: [{ provide: CustomerService, useValue: service }],
    };
  }
}

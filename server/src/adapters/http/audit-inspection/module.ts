import { DynamicModule, Module } from "@nestjs/common";
import { AuditInspectionService } from "../../../application/audit-inspection/service";
import { AuditInspectionController } from "./controller";

@Module({})
export class AuditInspectionModule {
  static register(service: AuditInspectionService): DynamicModule {
    return {
      module: AuditInspectionModule,
      controllers: [AuditInspectionController],
      providers: [{ provide: AuditInspectionService, useValue: service }],
    };
  }
}

import { DynamicModule, Module, OnApplicationShutdown } from "@nestjs/common";
import { HealthController } from "./adapters/http/health.controller";
import { PlatformAuthModule } from "./adapters/http/platform-auth/platform-auth.module";
import { StaffContextModule } from "./adapters/http/staff-context/module";
import { StaffContextService } from "./application/staff-context/service";
import { TenantUsersService } from "./application/tenant-users/service";
import { TenantUsersModule } from "./adapters/http/tenant-users/module";
import { OrmTenantUsers } from "./adapters/persistence/tenant-users/tenant-users.repository";
import { StaffAuthModule } from "./adapters/http/staff-auth/module";
import { PostgresHealth } from "./adapters/persistence/postgres-health";
import { CheckReadiness } from "./application/check-readiness";
import { StaffAuthService } from "./application/staff-auth/service";
import { PlatformAuth } from "./application/platform-auth/platform-auth";
import { OrmPlatformIpLimiter } from "./adapters/persistence/platform-auth/orm-platform-ip-limiter";
import { ScopedDataSource } from "./adapters/persistence/orm/runtime-sources";
import { SupportReadPort } from "./ports/support-read";
import { CustomerModule } from "./adapters/http/customer/module";
import { CustomerService } from "./application/customer/service";
import { ScopedCustomers } from "./adapters/persistence/customer/scoped-customers";
import { TemplateModule } from "./adapters/http/templates/module";
import { TemplateService } from "./application/templates/service";
import { ScopedTemplates } from "./adapters/persistence/templates/scoped-templates";
import { TenantAdministrationModule } from "./adapters/http/tenant-administration/module";
import { TenantAdministrationService } from "./application/tenant-administration/service";
import { ScopedRolesLocations } from "./adapters/persistence/tenant-administration/scoped-roles-locations";
import { VehicleModule } from "./adapters/http/vehicle/module";
import { VehicleService } from "./application/vehicle/service";
import { ScopedVehicles } from "./adapters/persistence/vehicle/scoped-vehicles";
import { AuditInspectionModule } from "./adapters/http/audit-inspection/module";
import { AuditInspectionService } from "./application/audit-inspection/service";
import { ScopedAuditInspection } from "./adapters/persistence/audit-inspection/audit.repository";
import { PlatformTenantsModule } from "./adapters/http/platform-tenants/module";
import { PlatformTenantsService } from "./application/platform-tenants/service";
import { OrmPlatformDirectory } from "./adapters/persistence/platform-tenants/orm-platform-directory";
import { AppointmentModule } from "./adapters/http/appointment/module";
import { AppointmentService } from "./application/appointment/service";
import { ScopedAppointments } from "./adapters/persistence/appointment/scoped-appointments";
import { SupportSessionsModule } from "./adapters/http/support-sessions/module";
import { SupportSessionsService } from "./application/support-sessions/service";
import { OrmSupportSessions } from "./adapters/persistence/support-sessions/orm-support-sessions";
import { IntakeModule } from "./adapters/http/intake/module";
import { IntakeService } from "./application/intake/service";
import { ScopedIntake } from "./adapters/persistence/intake/intake.repository";
import { VisitModule } from "./adapters/http/visit/module";
import { VisitService } from "./application/visit/service";
import { VisitTimelineService } from "./application/visit-timeline/service";
import { VisitTimelineModule } from "./adapters/http/visit-timeline/module";
import { ScopedVisitTimeline } from "./adapters/persistence/visit/visit-timeline.repository";
import { ScopedVisits } from "./adapters/persistence/visit/scoped-visits";
import { ServiceHistoryModule } from "./adapters/http/service-history/module";
import { ScopedServiceHistory } from "./adapters/persistence/history/service-history.repository";
import { OperationsModule } from "./adapters/http/operations/module";
import { OperationService } from "./application/operations/service";
import { ScopedOperations } from "./adapters/persistence/operations/scoped-operations";
import { VisitMediaModule } from "./adapters/http/visit-media/module";
import { ScopedVisitMedia } from "./adapters/persistence/media/scoped-visit-media";
import { PrivateFilesystem } from "./adapters/persistence/media/private-filesystem";
import { SharpMediaValidator } from "./adapters/media/sharp-media-validator";

export const SUPPORT_READ_PORT = Symbol("SUPPORT_READ_PORT");

export type ApiRuntimeSources = {
  tenant: ScopedDataSource<"tenant">;
  staff: ScopedDataSource<"staff">;
  platform: ScopedDataSource<"platform">;
  support: ScopedDataSource<"support">;
  directory: ScopedDataSource<"directory">;
  supportLifecycle: ScopedDataSource<"supportLifecycle">;
};

@Module({
  controllers: [HealthController],
})
export class AppModule {
  static withRuntime(
    sources: ApiRuntimeSources,
    service: StaffAuthService,
    platform: {
      auth: PlatformAuth;
      limiter: OrmPlatformIpLimiter;
      trustedProxies: string;
    },
    support: SupportReadPort,
    contextService: StaffContextService,
    directoryRole: string,
    supportLifecycleRole: string,
    mediaEnvironment: NodeJS.ProcessEnv = process.env,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        StaffAuthModule.register(service),
        PlatformAuthModule.register(
          platform.auth,
          platform.limiter,
          platform.trustedProxies,
        ),
        PlatformTenantsModule.register(
          new PlatformTenantsService(
            new OrmPlatformDirectory(sources.directory, directoryRole),
          ),
        ),
        SupportSessionsModule.register(
          new SupportSessionsService(
            new OrmSupportSessions(
              sources.supportLifecycle,
              supportLifecycleRole,
            ),
            support,
          ),
        ),
        StaffContextModule.register(contextService),
        TenantAdministrationModule.register(
          new TenantAdministrationService(
            new ScopedRolesLocations(contextService, sources.tenant),
          ),
        ),
        AuditInspectionModule.register(
          new AuditInspectionService(
            new ScopedAuditInspection(contextService, sources.tenant),
          ),
        ),
        TemplateModule.register(
          new TemplateService(
            new ScopedTemplates(contextService, sources.tenant),
          ),
        ),
        CustomerModule.register(
          new CustomerService(
            new ScopedCustomers(contextService, sources.tenant),
          ),
        ),
        VehicleModule.register(
          new VehicleService(
            new ScopedVehicles(contextService, sources.tenant),
          ),
        ),
        AppointmentModule.register(
          new AppointmentService(
            new ScopedAppointments(contextService, sources.tenant),
          ),
        ),
        IntakeModule.register(
          new IntakeService(
            new ScopedIntake(contextService, service, sources.tenant),
          ),
        ),
        VisitModule.register(
          new VisitService(
            new ScopedVisits(contextService, sources.tenant, service),
          ),
        ),
        ServiceHistoryModule.register(
          new ScopedServiceHistory(contextService, sources.tenant),
        ),
        VisitTimelineModule.register(
          new VisitTimelineService(
            new ScopedVisitTimeline(contextService, sources.tenant),
          ),
        ),
        OperationsModule.register(
          new OperationService(
            new ScopedOperations(contextService, sources.tenant),
          ),
        ),
        VisitMediaModule.register(
          new ScopedVisitMedia(
            contextService,
            sources.tenant,
            () => PrivateFilesystem.fromEnvironment(mediaEnvironment),
            new SharpMediaValidator(),
          ),
        ),
        TenantUsersModule.register(
          new TenantUsersService(
            new OrmTenantUsers(contextService, sources.tenant),
          ),
        ),
      ],
      providers: [
        {
          provide: "RUNTIME_SOURCES_SHUTDOWN",
          useValue: {
            onApplicationShutdown: async () => {
              await Promise.allSettled(
                Object.values(sources).map(async ({ dataSource }) => {
                  if (dataSource.isInitialized) await dataSource.destroy();
                }),
              );
            },
          } satisfies OnApplicationShutdown,
        },
        {
          provide: CheckReadiness,
          useFactory: () =>
            new CheckReadiness(new PostgresHealth(sources.tenant)),
        },
        { provide: SUPPORT_READ_PORT, useValue: support },
      ],
    };
  }
}

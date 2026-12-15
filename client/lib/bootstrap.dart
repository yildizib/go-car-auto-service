import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'core/context.dart';
import 'core/platform_context.dart';
import 'facade/platform_session_facade.dart';
import 'facade/platform_auth_facade.dart';
import 'facade/platform_auth_transport.dart';
import 'facade/platform_secure_store.dart';
import 'facade/session_facade.dart';
import 'facade/staff_auth_facade.dart';
import 'facade/staff_context_facade.dart';
import 'facade/template_facade.dart';
import 'service/template_service.dart';
import 'ui_service/template_controller.dart';
import 'service/staff_context_service.dart';
import 'ui_service/staff_context_controller.dart';
import 'facade/staff_auth_transport.dart';
import 'facade/staff_secure_store.dart';
import 'service/platform_session_service.dart';
import 'service/platform_auth_service.dart';
import 'service/session_service.dart';
import 'service/staff_auth_service.dart';
import 'ui/app.dart';
import 'ui_service/shell_controller.dart';
import 'ui_service/staff_auth_controller.dart';
import 'ui_service/platform_auth_controller.dart';
import 'facade/tenant_users_facade.dart';
import 'service/tenant_users_service.dart';
import 'ui_service/tenant_users_controller.dart';
import 'facade/customer_facade.dart';
import 'service/customer_service.dart';
import 'ui_service/customer_controller.dart';
import 'facade/tenant_administration_facade.dart';
import 'service/tenant_administration_service.dart';
import 'ui_service/tenant_administration_controller.dart';
import 'facade/vehicle_facade.dart';
import 'service/vehicle_service.dart';
import 'ui_service/vehicle_controller.dart';
import 'facade/audit_facade.dart';
import 'facade/tenant_trash_facade.dart';
import 'service/audit_service.dart';
import 'service/tenant_trash_service.dart';
import 'ui_service/audit_controller.dart';
import 'ui_service/tenant_trash_controller.dart';
import 'facade/platform_tenants_facade.dart';
import 'service/platform_tenants_service.dart';
import 'ui_service/platform_tenants_controller.dart';
import 'facade/appointment_facade.dart';
import 'service/appointment_service.dart';
import 'ui_service/appointment_controller.dart';
import 'facade/platform_support_facade.dart';
import 'service/platform_support_service.dart';
import 'ui_service/platform_support_controller.dart';
import 'facade/intake_facade.dart';
import 'facade/media_picker_facade.dart';
import 'service/intake_service.dart';
import 'service/intake_camera_service.dart';
import 'ui_service/intake_controller.dart';
import 'facade/visit_facade.dart';
import 'service/visit_service.dart';
import 'ui_service/visit_controller.dart';
import 'facade/visit_timeline_facade.dart';
import 'service/visit_timeline_service.dart';
import 'ui_service/visit_timeline_controller.dart';
import 'facade/visit_media_facade.dart';
import 'service/visit_media_service.dart';
import 'ui_service/visit_media_controller.dart';
import 'facade/maintenance_operation_facade.dart';
import 'facade/maintenance_operation_transport.dart';
import 'service/maintenance_operation_service.dart';
import 'facade/service_history_facade.dart';
import 'service/service_history_service.dart';
import 'ui_service/service_history_controller.dart';

// There is no identity integration yet; never invent an authenticated session.
class UnavailableSession implements SessionFacade {
  @override
  Future<ActiveContext?> activeContext() async => null;
}

class UnavailablePlatformSession implements PlatformSessionFacade {
  @override
  Future<PlatformContext?> activePlatformContext() async => null;
}

void startApp({required bool platform}) {
  WidgetsFlutterBinding.ensureInitialized();
  const platformBase = String.fromEnvironment(
    'GO_ELECTRIC_PLATFORM_API_BASE_URL',
  );
  const platformLoopback = bool.fromEnvironment(
    'GO_ELECTRIC_ALLOW_HTTP_LOOPBACK',
  );
  PlatformAuthFacade? platformFacade;
  if (platform && platformBase.isNotEmpty) {
    platformFacade = PlatformAuthFacade(
      PlatformHttpTransport(
        Uri.parse(platformBase),
        allowInsecureLoopback: platformLoopback,
      ),
      const SecurePlatformCredentialStore(OsPlatformSecureBackend.production()),
    );
  }
  final controller = platform
      ? ShellController.platform(
          PlatformSessionService(
            platformFacade ?? UnavailablePlatformSession(),
          ),
        )
      : ShellController.service(SessionService(UnavailableSession()));
  controller.load();
  final platformAuth = platformFacade == null
      ? null
      : PlatformAuthController(
          PlatformAuthService(platformFacade),
          onSessionChanged: controller.load,
        );
  final platformTenants = platformFacade == null || platformAuth == null
      ? null
      : PlatformTenantsController(
          PlatformTenantsService(PlatformTenantsFacade(platformFacade)),
          onSessionExpired: platformAuth.signOut,
        );
  final platformSupport = platformFacade == null || platformAuth == null
      ? null
      : PlatformSupportController(
          PlatformSupportService(
            PlatformSupportFacade(
              platformFacade,
              PlatformTenantsFacade(platformFacade),
            ),
          ),
          onSessionExpired: platformAuth.signOut,
        );
  StaffAuthController? staffAuth;
  StaffContextController? staffContext;
  TenantUsersControllerFactory? tenantUsers;
  CustomerController? customers;
  VehicleController? vehicles;
  AppointmentController? appointments;
  IntakeController? intake;
  VisitController? visits;
  ServiceHistoryControllerFactory? serviceHistory;
  VisitMediaController? visitMedia;
  TemplateController? templates;
  TenantAdministrationController? administration;
  AuditController? audit;
  TenantTrashController? trash;
  if (!platform) {
    const apiBase = String.fromEnvironment('GO_ELECTRIC_API_BASE_URL');
    const allowLoopback = bool.fromEnvironment(
      'GO_ELECTRIC_ALLOW_HTTP_LOOPBACK',
    );
    if (apiBase.isNotEmpty) {
      final transport = StaffHttpTransport(
        Uri.parse(apiBase),
        allowInsecureLoopback: allowLoopback,
      );
      final facade = StaffAuthFacade(
        transport,
        const SecureStaffCredentialStore(OsStaffSecureBackend.production()),
      );
      staffAuth = StaffAuthController(StaffAuthService(facade));
      staffContext = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)),
      );
      tenantUsers = TenantUsersControllerFactory(
        TenantUsersService(TenantUsersFacade(facade, transport)),
        staffContext,
        staffAuth,
        onAccessChanged: staffContext.revalidate,
      );
      customers = CustomerController(
        CustomerService(CustomerFacade(facade, transport)),
        staffContext,
      );
      vehicles = VehicleController(
        VehicleService(VehicleFacade(facade, transport)),
        CustomerService(CustomerFacade(facade, transport)),
        staffContext,
      );
      appointments = AppointmentController(
        AppointmentService(AppointmentFacade(facade, transport)),
        CustomerService(CustomerFacade(facade, transport)),
        VehicleService(VehicleFacade(facade, transport)),
        staffContext,
      );
      intake = IntakeController(
        IntakeService(IntakeFacade(facade, transport)),
        CustomerService(CustomerFacade(facade, transport)),
        VehicleService(VehicleFacade(facade, transport)),
        staffContext,
        camera: !kIsWeb && defaultTargetPlatform == TargetPlatform.android
            ? IntakeCameraService(
                picker: MediaPickerFacade(recognize: (path) async {
                  try {
                    return await const MethodChannel(
                            'go_electric/intake_capture')
                        .invokeMethod<String>('recognize', {'path': path});
                  } on PlatformException {
                    return null;
                  }
                }),
              )
            : null,
        media: VisitMediaController(
          VisitMediaService(VisitMediaFacade(facade, transport)),
          staffContext,
        ),
      );
      final visitService = VisitService(VisitFacade(facade, transport));
      final visitTimelineService = VisitTimelineService(
        VisitTimelineFacade(facade, transport),
      );
      serviceHistory = ServiceHistoryControllerFactory(
        ServiceHistoryService(ServiceHistoryFacade(facade, transport)),
        visitService,
        visitTimelineService,
        staffContext,
      );
      visits = VisitController(
        visitService,
        staffContext,
        timeline: VisitTimelineController(visitTimelineService, staffContext),
        maintenance: MaintenanceOperationService(
          MaintenanceOperationFacade(
            facade,
            MaintenanceOperationTransport(
              Uri.parse(apiBase),
              allowInsecureLoopback: allowLoopback,
            ),
          ),
        ),
        maintenanceTemplates: TemplateService(
          TemplateFacade(facade, transport),
        ),
        operationMedia: OperationMediaService(
          VisitMediaFacade(facade, transport),
        ),
      );
      visitMedia = VisitMediaController(
        VisitMediaService(VisitMediaFacade(facade, transport)),
        staffContext,
      );
      templates = TemplateController(
        TemplateService(TemplateFacade(facade, transport)),
        staffContext,
      );
      administration = TenantAdministrationController(
        TenantAdministrationService(
          TenantAdministrationFacade(facade, transport),
        ),
        staffContext,
        staffAuth,
      );
      audit = AuditController(
        AuditService(AuditFacade(facade, transport)),
        staffContext,
      );
      trash = TenantTrashController(
        TenantTrashService(TenantTrashFacade(facade, transport)),
        staffContext,
      );
      staffAuth.resume();
    }
  }
  runApp(
    FoundationApp(
      controller: controller,
      staffAuth: staffAuth,
      platformAuth: platformAuth,
      platformTenants: platformTenants,
      platformSupport: platformSupport,
      staffContext: staffContext,
      tenantUsers: tenantUsers,
      customers: customers,
      vehicles: vehicles,
      appointments: appointments,
      intake: intake,
      visits: visits,
      serviceHistory: serviceHistory,
      visitMedia: visitMedia,
      templates: templates,
      administration: administration,
      audit: audit,
      trash: trash,
    ),
  );
}

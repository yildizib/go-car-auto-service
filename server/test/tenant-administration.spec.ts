import {
  TenantAdministrationInputError,
  TenantAdministrationService,
} from "../src/application/tenant-administration/service";
import { TenantAdministrationPort } from "../src/ports/tenant-administration";

it("validates administration input before invoking the scoped port", () => {
  const store: TenantAdministrationPort = {
    effectivePermissions: jest.fn(),
    permissionCatalog: jest.fn(),
    roles: jest.fn(),
    role: jest.fn(),
    rolePermissions: jest.fn(),
    createRole: jest.fn(),
    updateRole: jest.fn(),
    setRolePermission: jest.fn(),
    locations: jest.fn(),
    location: jest.fn(),
    createLocation: jest.fn(),
    updateLocation: jest.fn(),
    settings: jest.fn(),
    updateSettings: jest.fn(),
    deleteRole: jest.fn(),
    deletedRoles: jest.fn(),
    deletedRole: jest.fn(),
    restoreRole: jest.fn(),
  };
  const service = new TenantAdministrationService(store);
  const selection = {
    token: "token",
    tenantId: "1",
    locationId: "1",
    requestId: "request",
  };
  service.roles(selection);
  service.deleteRole(selection, "3", "1");
  service.deletedRoles(selection, 25, 0);
  service.deletedRole(selection, "3");
  service.restoreRole(selection, "3", "2");
  expect(store.deleteRole).toHaveBeenCalledWith(selection, "3", "1");
  expect(store.deletedRoles).toHaveBeenCalledWith(selection, 25, 0);
  expect(store.deletedRole).toHaveBeenCalledWith(selection, "3");
  expect(store.restoreRole).toHaveBeenCalledWith(selection, "3", "2");
  service.permissionCatalog(selection);
  service.effectivePermissions(selection);
  service.role(selection, "1");
  service.rolePermissions(selection, "1");
  service.createRole(selection, "Chief");
  service.updateRole(selection, "1", "2", "Chief", "active");
  service.setRolePermission(selection, "1", "2", "location.manage", true);
  service.locations(selection);
  service.location(selection, "1");
  service.createLocation(selection, "North");
  service.updateLocation(selection, "1", "2", "North", "inactive");
  service.settings(selection);
  service.updateSettings(selection, "2", "Garage", "tr");
  expect(store.updateSettings).toHaveBeenCalledWith(
    selection,
    "2",
    "Garage",
    "tr",
  );
  for (const invalid of ["0", "01", "-1", "9223372036854775808"]) {
    expect(() => service.role(selection, invalid)).toThrow(
      TenantAdministrationInputError,
    );
  }
  for (const invalid of ["", " Name", "Name ", "x".repeat(201)]) {
    expect(() => service.createLocation(selection, invalid)).toThrow(
      TenantAdministrationInputError,
    );
  }
  expect(() =>
    service.updateLocation(selection, "1", "2", "North", "deleted"),
  ).toThrow(TenantAdministrationInputError);
  expect(() =>
    service.setRolePermission(selection, "1", "1", "platform.admin", true),
  ).toThrow(TenantAdministrationInputError);
  expect(() =>
    service.setRolePermission(
      selection,
      "1",
      "1",
      "role.manage",
      "true" as unknown as boolean,
    ),
  ).toThrow(TenantAdministrationInputError);
  expect(() => service.updateSettings(selection, "1", "Garage", "fr")).toThrow(
    TenantAdministrationInputError,
  );
});

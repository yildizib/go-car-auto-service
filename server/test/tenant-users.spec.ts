import {
  TenantUserInputError,
  TenantUsersService,
  tenantUserId,
} from "../src/application/tenant-users/service";
import { TenantUsersPort } from "../src/ports/tenant-users";

it("validates canonical identifiers, versions and membership input", async () => {
  const store: TenantUsersPort = {
    list: jest.fn().mockResolvedValue([]),
    options: jest.fn(),
    detail: jest.fn(),
    assign: jest.fn(),
    create: jest.fn().mockResolvedValue("8"),
    resetPassword: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue({
      id: "1",
      displayName: "Name",
      status: "active",
      version: "2",
    }),
  };
  const service = new TenantUsersService(store);
  const selection = {
    token: "token",
    tenantId: "1",
    locationId: "1",
    requestId: "request",
  };
  expect(await service.list(selection)).toEqual([]);
  expect(() => service.list(selection, ["25"] as unknown as string)).toThrow(
    TenantUserInputError,
  );
  expect(() =>
    service.list(selection, "25", ["0"] as unknown as string),
  ).toThrow(TenantUserInputError);
  for (const [limit, offset] of [
    ["0", "0"],
    ["101", "0"],
    ["01", "0"],
    ["25", "1000001"],
    ["25", "-1"],
  ])
    expect(() => service.list(selection, limit, offset)).toThrow(
      TenantUserInputError,
    );
  service.options(selection);
  service.detail(selection, "1");
  service.assign(selection, "1", "1", "role", "2", true);
  expect(() => service.assign(selection, "1", "1", "other", "2", true)).toThrow(
    TenantUserInputError,
  );
  expect((await service.create(selection, "login", "Name")).id).toBe("8");
  expect(
    (await service.resetPassword(selection, "1", "1")).temporaryPassword,
  ).toHaveLength(43);
  await expect(service.create(selection, " bad ", "Name")).rejects.toThrow(
    TenantUserInputError,
  );
  await expect(service.create(selection, "login", "")).rejects.toThrow(
    TenantUserInputError,
  );
  expect(
    await service.update(selection, "1", "1", "Name", "active"),
  ).toMatchObject({ version: "2" });
  for (const id of ["0", "01", "-1", "9223372036854775808", "not-id"])
    expect(() => tenantUserId(id)).toThrow(TenantUserInputError);
  expect(tenantUserId("9223372036854775807")).toBe("9223372036854775807");
  for (const [id, version, name, status] of [
    ["0", "1", "Name", "active"],
    ["1", "0", "Name", "active"],
    ["1", "1", " Name", "active"],
    ["1", "1", "", "active"],
    ["1", "1", "Name", "deleted"],
  ])
    expect(() => service.update(selection, id, version, name, status)).toThrow(
      TenantUserInputError,
    );
});

import {
  PlatformTenantInputError,
  PlatformTenantUnauthorized,
  PlatformTenantsService,
} from "../src/application/platform-tenants/service";
import {
  newSessionToken,
  verifyPassword,
} from "../src/domain/staff-auth/password";
import { PlatformTenantsPort } from "../src/ports/platform-tenants";

const access = {
  token: newSessionToken(),
  requestId: "d76e3e0b-2d58-4df6-bd21-8faeecddba02",
};
const input = {
  name: "Garage",
  defaultLocale: "en",
  locationName: "Main",
  adminLogin: "admin",
  adminName: "Admin",
};
const tenant = {
  id: "1",
  name: "Garage",
  status: "active",
  defaultLocale: "en",
};
function fixture() {
  const store: PlatformTenantsPort = {
    list: jest.fn().mockResolvedValue([tenant]),
    detail: jest.fn().mockResolvedValue(tenant),
    create: jest.fn().mockResolvedValue(tenant),
  };
  return { store, service: new PlatformTenantsService(store) };
}

it("validates pagination and lossless identifiers before delegating", async () => {
  const { store, service } = fixture();
  expect(await service.list(access)).toEqual([tenant]);
  await service.detail(access, "9223372036854775807");
  for (const value of ["0", "01", "9223372036854775808"])
    expect(() => service.detail(access, value)).toThrow(
      PlatformTenantInputError,
    );
  for (const limit of ["0", "101", "01"])
    expect(() => service.list(access, limit)).toThrow(PlatformTenantInputError);
  expect(store.list).toHaveBeenCalledTimes(1);
});

it("returns the temporary password only after the store commits and stores only its hash", async () => {
  const { store, service } = fixture();
  const result = await service.create(access, input);
  const saved = jest.mocked(store.create).mock.calls[0][1];
  expect(
    await verifyPassword(result.temporaryPassword, saved.passwordHash),
  ).toBe(true);
  expect(saved.passwordHash).not.toContain(result.temporaryPassword);
  expect(result.tenant).toEqual(tenant);
});

it("rejects malformed access and input without invoking the adapter", async () => {
  const { store, service } = fixture();
  await expect(
    service.create({ ...access, token: "bad" }, input),
  ).rejects.toThrow(PlatformTenantUnauthorized);
  await expect(
    service.create(access, { ...input, name: " bad" }),
  ).rejects.toThrow(PlatformTenantInputError);
  await expect(
    service.create(access, { ...input, defaultLocale: "de" }),
  ).rejects.toThrow(PlatformTenantInputError);
  expect(store.create).not.toHaveBeenCalled();
});

it("does not return a credential if the transaction fails", async () => {
  const { store, service } = fixture();
  jest
    .mocked(store.create)
    .mockRejectedValue(new Error("transaction rolled back"));
  await expect(service.create(access, input)).rejects.toThrow(
    "transaction rolled back",
  );
});

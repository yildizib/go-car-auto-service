import {
  StaffContextInputError,
  StaffContextService,
  StaffContextUnavailable,
} from "../src/application/staff-context/service";
import {
  StaffAuthFailure,
  StaffAuthService,
} from "../src/application/staff-auth/service";
import { StaffContextStore } from "../src/ports/staff-context/store";
import { newSessionToken } from "../src/domain/staff-auth/password";

describe("staff context decisions", () => {
  const token = newSessionToken();
  const auth = { current: jest.fn() } as unknown as StaffAuthService;
  let store: jest.Mocked<StaffContextStore>;
  let service: StaffContextService;
  beforeEach(() => {
    jest
      .mocked(auth.current)
      .mockResolvedValue({ userId: "1", mustChangePassword: false });
    store = {
      tenants: jest.fn().mockResolvedValue([{ id: "1", name: "Tenant" }]),
      locations: jest.fn().mockResolvedValue([{ id: "2", name: "Location" }]),
      selection: jest.fn().mockResolvedValue({
        tenantId: "1",
        tenantName: "Tenant",
        locationId: "2",
        locationName: "Location",
        actorId: "3",
      }),
    };
    service = new StaffContextService(auth, store);
  });
  it("returns only context choices checked through the active session", async () => {
    expect(await service.tenants(token)).toEqual([{ id: "1", name: "Tenant" }]);
    expect(await service.locations(token, "1")).toEqual([
      { id: "2", name: "Location" },
    ]);
    expect((await service.resolve(token, "1", "2")).actorId).toBe("3");
    expect(auth.current).toHaveBeenCalledWith(token, true);
  });
  it("rejects malformed IDs, unknown assignments and invalid sessions", async () => {
    await expect(service.locations(token, "01")).rejects.toBeInstanceOf(
      StaffContextInputError,
    );
    await expect(
      service.resolve(token, "1", "9223372036854775808"),
    ).rejects.toBeInstanceOf(StaffContextInputError);
    await expect(service.locations(token, "2")).rejects.toBeInstanceOf(
      StaffContextUnavailable,
    );
    store.selection.mockResolvedValueOnce(null);
    await expect(service.resolve(token, "1", "2")).rejects.toBeInstanceOf(
      StaffContextUnavailable,
    );
    await expect(service.tenants("bad")).rejects.toBeInstanceOf(
      StaffAuthFailure,
    );
    jest
      .mocked(auth.current)
      .mockRejectedValueOnce(new StaffAuthFailure("change_required"));
    await expect(service.tenants(token)).rejects.toMatchObject({
      kind: "change_required",
    });
  });
});

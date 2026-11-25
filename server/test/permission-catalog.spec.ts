import {
  DEFAULT_ROLE_GRANTS,
  PERMISSION_CATALOG_VERSION,
  PERMISSION_KEYS,
} from "../src/domain/permissions/catalog";

describe("versioned tenant permission catalog", () => {
  it("contains unique keys and no platform rights", () => {
    expect(PERMISSION_CATALOG_VERSION).toBe(1);
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    expect(PERMISSION_KEYS.every((key) => !key.startsWith("platform."))).toBe(
      true,
    );
  });
  it("grants admin all keys and chief close/cancel over the equal operational defaults", () => {
    expect(DEFAULT_ROLE_GRANTS["Tenant Admin"]).toEqual(PERMISSION_KEYS);
    expect(DEFAULT_ROLE_GRANTS.Reception).toEqual(
      DEFAULT_ROLE_GRANTS.Technician,
    );
    expect(DEFAULT_ROLE_GRANTS.Chief).toEqual([
      ...DEFAULT_ROLE_GRANTS.Reception,
      "visit.close",
      "visit.cancel",
    ]);
    expect(DEFAULT_ROLE_GRANTS.Reception).not.toContain("visit.close");
    expect(DEFAULT_ROLE_GRANTS.Reception).not.toContain("trash.restore");
    expect(DEFAULT_ROLE_GRANTS.Reception).not.toContain("customer.delete");
  });
});

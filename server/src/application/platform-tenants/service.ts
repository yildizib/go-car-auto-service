import {
  hashPassword,
  newSessionToken,
  tokenHash,
} from "../../domain/staff-auth/password";
import {
  PlatformTenantAccess,
  PlatformTenantsPort,
} from "../../ports/platform-tenants";

export class PlatformTenantInputError extends Error {}
export class PlatformTenantUnauthorized extends Error {}
export class PlatformTenantConflict extends Error {}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxId = 9223372036854775807n;

function accessValid(access: PlatformTenantAccess): void {
  if (
    !access ||
    typeof access.token !== "string" ||
    !tokenHash(access.token) ||
    typeof access.requestId !== "string" ||
    !uuid.test(access.requestId)
  )
    throw new PlatformTenantUnauthorized();
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value === value.trim() &&
    !Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  );
}
function id(value: unknown): asserts value is string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > maxId
  )
    throw new PlatformTenantInputError();
}
function page(value: unknown, max: number, min: number): number {
  if (
    typeof value !== "string" ||
    !/^(0|[1-9][0-9]*)$/.test(value) ||
    value.length > 7 ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new PlatformTenantInputError();
  return Number(value);
}

export class PlatformTenantsService {
  constructor(private readonly store: PlatformTenantsPort) {}

  list(access: PlatformTenantAccess, limit = "25", offset = "0") {
    accessValid(access);
    return this.store.list(
      access,
      page(limit, 100, 1),
      page(offset, 1000000, 0),
    );
  }
  detail(access: PlatformTenantAccess, tenantId: string) {
    accessValid(access);
    id(tenantId);
    return this.store.detail(access, tenantId);
  }
  async create(
    access: PlatformTenantAccess,
    input: {
      name: string;
      defaultLocale: string;
      locationName: string;
      adminLogin: string;
      adminName: string;
    },
  ) {
    accessValid(access);
    if (
      !input ||
      !text(input.name, 200) ||
      !text(input.locationName, 200) ||
      !text(input.adminLogin, 128) ||
      !text(input.adminName, 200) ||
      !["tr", "en", "es"].includes(input.defaultLocale)
    )
      throw new PlatformTenantInputError();
    const temporaryPassword = newSessionToken();
    const passwordHash = await hashPassword(temporaryPassword);
    const tenant = await this.store.create(access, {
      name: input.name,
      defaultLocale: input.defaultLocale as "tr" | "en" | "es",
      locationName: input.locationName,
      adminLogin: input.adminLogin,
      adminName: input.adminName,
      passwordHash,
    });
    return { tenant, temporaryPassword };
  }
}

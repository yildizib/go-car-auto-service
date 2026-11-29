import { tokenHash } from "../../domain/staff-auth/password";
import { SupportReadPort } from "../../ports/support-read";
import {
  SupportSessionAccess,
  SupportSessionUnauthorized,
  SupportSessionsPort,
} from "../../ports/support-sessions";

export class SupportSessionInputError extends Error {}
export class SupportSummaryUnavailable extends Error {}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxId = 9223372036854775807n;

function validAccess(access: SupportSessionAccess): void {
  if (
    !access ||
    typeof access.token !== "string" ||
    !tokenHash(access.token) ||
    typeof access.requestId !== "string" ||
    !uuid.test(access.requestId)
  )
    throw new SupportSessionUnauthorized();
}
function id(value: unknown): asserts value is string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > maxId
  )
    throw new SupportSessionInputError();
}
function page(value: unknown, max: number, min: number): number {
  if (
    typeof value !== "string" ||
    !/^(0|[1-9][0-9]*)$/.test(value) ||
    value.length > 7 ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new SupportSessionInputError();
  return Number(value);
}

export class SupportSessionsService {
  constructor(
    private readonly sessions: SupportSessionsPort,
    private readonly reads: SupportReadPort,
  ) {}

  list(
    access: SupportSessionAccess,
    tenantId?: string,
    limit = "25",
    offset = "0",
  ) {
    validAccess(access);
    if (tenantId !== undefined) id(tenantId);
    return this.sessions.list(access, {
      ...(tenantId === undefined ? {} : { tenantId }),
      limit: page(limit, 100, 1),
      offset: page(offset, 1000000, 0),
    });
  }

  open(
    access: SupportSessionAccess,
    input: { tenantId: string; reason: string; durationMinutes: number },
  ) {
    validAccess(access);
    if (!input) throw new SupportSessionInputError();
    id(input.tenantId);
    if (
      typeof input.reason !== "string" ||
      !input.reason.trim() ||
      input.reason.length > 1000 ||
      Array.from(input.reason).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      }) ||
      !Number.isInteger(input.durationMinutes) ||
      input.durationMinutes < 1 ||
      input.durationMinutes > 60
    )
      throw new SupportSessionInputError();
    return this.sessions.open(access, {
      tenantId: input.tenantId,
      reason: input.reason.trim(),
      durationMinutes: input.durationMinutes,
    });
  }

  end(access: SupportSessionAccess, sessionId: string) {
    validAccess(access);
    id(sessionId);
    return this.sessions.end(access, sessionId);
  }

  async summary(access: SupportSessionAccess, sessionId: string) {
    validAccess(access);
    id(sessionId);
    try {
      return await this.reads.readTenantSummary({
        accessToken: access.token,
        supportSessionId: sessionId,
        requestId: access.requestId,
      });
    } catch {
      // The read adapter deliberately does not distinguish denial from audit failure.
      throw new SupportSummaryUnavailable();
    }
  }
}

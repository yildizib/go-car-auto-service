import { BadRequestException } from "@nestjs/common";
import { AssociationFilter } from "../../../ports/service-history";
import { VisitFilter } from "../../../ports/visit";
import {
  appointmentInstant,
  decimalId,
  pagination,
} from "../contracts/scalars";

export const historyVisitStatuses = ["open", "closed", "canceled"] as const;
export const associationStates = ["current", "prior"] as const;

function validateQuery(query: Record<string, unknown>, filters: string[]) {
  for (const [key, value] of Object.entries(query)) {
    if (
      !["limit", "offset", ...filters].includes(key) ||
      typeof value !== "string"
    )
      throw new BadRequestException("Invalid history filter");
  }
  return query as Record<string, string | undefined>;
}

function enumFilter<T extends string>(
  value: string | undefined,
  values: readonly T[],
) {
  if (value === undefined) return undefined;
  const match = values.find((option) => option === value);
  if (!match) throw new BadRequestException("Invalid history filter");
  return match;
}

function historyInstant(value: string | undefined) {
  return value === undefined
    ? undefined
    : appointmentInstant(value).replace(
        /\.(\d+)Z$/,
        (_, digits: string) => `.${digits.padEnd(6, "0")}Z`,
      );
}

export function visitHistoryFilter(
  query: Record<string, unknown>,
): VisitFilter {
  const { limit, offset, locationId, status, from, to } = validateQuery(query, [
    "locationId",
    "status",
    "from",
    "to",
  ]);
  const start = historyInstant(from);
  const end = historyInstant(to);
  if (start && end && start >= end)
    throw new BadRequestException("Invalid history date range");
  return {
    ...pagination(limit, offset),
    locationId: locationId === undefined ? undefined : decimalId(locationId),
    status: enumFilter(status, historyVisitStatuses),
    from: start,
    to: end,
  };
}

export function associationHistoryFilter(
  query: Record<string, unknown>,
): AssociationFilter {
  const { limit, offset, state } = validateQuery(query, ["state"]);
  return {
    ...pagination(limit, offset),
    state: enumFilter(state, associationStates),
  };
}

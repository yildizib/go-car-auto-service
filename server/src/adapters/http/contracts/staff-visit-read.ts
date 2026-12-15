import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Response } from "express";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { VisitFailure, VisitInvalid } from "../../../application/visit/service";
import { decimalId } from "./scalars";

export function visitReadSelection(
  auth: string,
  tenant: string,
  location: string,
  res: Response,
) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth ?? "")?.[1];
  if (!token) throw new UnauthorizedException("Invalid session");
  const request = res.getHeader("x-request-id");
  if (typeof request !== "string") throw new Error("Missing server request ID");
  return {
    token,
    tenant: decimalId(tenant),
    location: decimalId(location),
    request,
  };
}

export async function mapVisitReadErrors<T>(
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof VisitInvalid ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException();
    if (error instanceof VisitFailure) {
      if (error.kind === "forbidden") throw new ForbiddenException();
      if (error.kind === "not_found") throw new NotFoundException();
    }
    if (error instanceof StaffContextUnavailable)
      throw new ForbiddenException();
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired" || error.kind === "change_required")
        throw new ForbiddenException();
      throw new UnauthorizedException();
    }
    throw error;
  }
}

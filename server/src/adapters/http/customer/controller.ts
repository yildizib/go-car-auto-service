import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Response } from "express";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import { CustomerValidationError } from "../../../domain/customer/customer";
import {
  CustomerFailure,
  CustomerService,
} from "../../../application/customer/service";
import { CustomerSelection } from "../../../ports/customer";
import { decimalId, pagination } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

export class ContactDto {
  @ApiProperty() @IsString() @MaxLength(500) fullName!: string;
  @ApiProperty() @IsString() @MaxLength(500) phone!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  email?: string | null;
  @ApiProperty() @IsBoolean() isPrimary!: boolean;
}
export class CustomerDto {
  @ApiProperty({ enum: ["person", "organization"] })
  @IsIn(["person", "organization"])
  kind!: "person" | "organization";
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  firstName?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  lastName?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  organizationName?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  phone?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  email?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nationalId?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  taxId?: string | null;
  @ApiProperty({ enum: ["active", "inactive"] })
  @IsIn(["active", "inactive"])
  status!: "active" | "inactive";
}
export class CreateCustomerDto {
  @ApiProperty({ type: CustomerDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CustomerDto)
  customer!: CustomerDto;
  @ApiPropertyOptional({ type: ContactDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ContactDto)
  primaryContact?: ContactDto;
}
export class UpdateCustomerDto {
  @ApiProperty() @IsString() version!: string;
  @ApiProperty({ type: CustomerDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CustomerDto)
  customer!: CustomerDto;
}
export class UpdateContactDto {
  @ApiProperty() @IsString() version!: string;
  @ApiProperty({ type: ContactDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ContactDto)
  contact!: ContactDto;
}

export class CustomerResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ["person", "organization"] }) kind!: string;
  @ApiProperty({ type: String, nullable: true }) firstName!: string | null;
  @ApiProperty({ type: String, nullable: true }) lastName!: string | null;
  @ApiProperty({ type: String, nullable: true }) organizationName!:
    | string
    | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ enum: ["active", "inactive"] }) status!: string;
  @ApiProperty() version!: string;
}
export class ContactResponse extends ContactDto {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
}
export class CustomerDetailResponse extends CustomerResponse {
  @ApiProperty({ type: [ContactResponse] }) contacts!: ContactResponse[];
}
export class CustomerListResponse {
  @ApiProperty({ type: [CustomerResponse] }) items!: CustomerResponse[];
}
class VersionBody {
  @ApiProperty() @IsString() version!: string;
}
class CustomerVersionResponse extends VersionBody {
  @ApiProperty() id!: string;
}
class TrashedCustomerResponse extends CustomerResponse {
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty() deletedBy!: string;
}
class TrashedCustomerDetailResponse extends TrashedCustomerResponse {
  @ApiProperty({ type: [ContactResponse] }) contacts!: ContactResponse[];
}
class TrashedCustomerListResponse {
  @ApiProperty({ type: [TrashedCustomerResponse] })
  items!: TrashedCustomerResponse[];
}

function selection(
  auth: string | undefined,
  tenant: string | undefined,
  location: string | undefined,
  res: Response,
): CustomerSelection {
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
async function mapErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof CustomerValidationError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid customer data");
    if (error instanceof CustomerFailure) {
      if (error.kind === "forbidden")
        throw new ForbiddenException(error.message);
      if (error.kind === "not_found")
        throw new NotFoundException(error.message);
      throw new ConflictException(error.message);
    }
    if (error instanceof StaffContextUnavailable)
      throw new ForbiddenException("Selection unavailable");
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired" || error.kind === "change_required")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw error;
  }
}

@ApiTags("customers")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("customers")
export class CustomerController {
  constructor(
    @Inject(CustomerService) private readonly service: CustomerService,
  ) {}
  @Post(":id/delete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: CustomerVersionResponse,
    description:
      "Requires customer.read, customer.delete, the current version and no active service reference.",
  })
  delete(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.delete(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CustomerListResponse })
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("search") search?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const s = selection(auth, tenant, location, res);
    if (
      search !== undefined &&
      (typeof search !== "string" || search.length > 500)
    )
      throw new BadRequestException("Invalid search");
    const page = pagination(limit, offset);
    return mapErrors(async () => ({
      items: await this.service.list(s, search ?? "", page.limit, page.offset),
    }));
  }
  @Get("suggestions")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CustomerListResponse })
  @ApiQuery({ name: "search", required: true })
  suggestions(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("search") search: string,
  ) {
    if (typeof search !== "string" || !search.trim() || search.length > 500)
      throw new BadRequestException("Invalid search");
    return mapErrors(async () => ({
      items: await this.service.list(
        selection(auth, tenant, location, res),
        search,
        25,
        0,
      ),
    }));
  }
  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CustomerDetailResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return mapErrors(() =>
      this.service.detail(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }
  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: CustomerResponse })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreateCustomerDto,
  ) {
    return mapErrors(() =>
      this.service.create(
        selection(auth, tenant, location, res),
        body.customer,
        body.primaryContact,
      ),
    );
  }
  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CustomerResponse })
  update(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: UpdateCustomerDto,
  ) {
    return mapErrors(() =>
      this.service.update(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        body.customer,
      ),
    );
  }
  @Post(":id/contacts")
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: ContactResponse })
  createContact(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: ContactDto,
  ) {
    return mapErrors(() =>
      this.service.saveContact(
        selection(auth, tenant, location, res),
        decimalId(id),
        body,
      ),
    );
  }
  @Patch(":id/contacts/:contactId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: ContactResponse })
  updateContact(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Param("contactId") contactId: string,
    @Body() body: UpdateContactDto,
  ) {
    return mapErrors(() =>
      this.service.saveContact(
        selection(auth, tenant, location, res),
        decimalId(id),
        body.contact,
        { id: decimalId(contactId), version: decimalId(body.version) },
      ),
    );
  }
}

@ApiTags("trash")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@Controller("trash/customers")
export class CustomerTrashController {
  constructor(
    @Inject(CustomerService) private readonly service: CustomerService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  })
  @ApiQuery({
    name: "offset",
    required: false,
    schema: { type: "integer", minimum: 0, maximum: 1000000, default: 0 },
  })
  @ApiOkResponse({
    type: TrashedCustomerListResponse,
    description:
      "Deleted customers in the selected tenant. Requires customer.read, customer.delete and trash.read.",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    return mapErrors(async () => {
      const s = selection(auth, tenant, location, res);
      const page = pagination(limit, offset);
      return {
        items: await this.service.listDeleted(s, page.limit, page.offset),
      };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TrashedCustomerDetailResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return mapErrors(() =>
      this.service.deletedDetail(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }

  @Post(":id/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: CustomerVersionResponse,
    description:
      "Also requires trash.restore and the current version. An organization must retain its primary contact.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.restore(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
}

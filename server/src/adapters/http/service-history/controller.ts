import {
  applyDecorators,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Query,
  Res,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Response } from "express";
import {
  HistoryAssociation,
  HistoryVisit,
  ServiceHistoryReader,
} from "../../../ports/service-history";
import { ErrorResponse } from "../contracts/responses";
import { decimalId } from "../contracts/scalars";
import {
  mapVisitReadErrors,
  visitReadSelection,
} from "../contracts/staff-visit-read";
import {
  associationHistoryFilter,
  associationStates,
  visitHistoryFilter,
  historyVisitStatuses,
} from "./filters";

export const SERVICE_HISTORY_READER = Symbol("SERVICE_HISTORY_READER");

class HistoryVisitItem implements HistoryVisit {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty() locationName!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() customerDeleted!: boolean;
  @ApiProperty() vehicleId!: string;
  @ApiProperty() vehicleDeleted!: boolean;
  @ApiProperty() customerName!: string;
  @ApiProperty() plate!: string;
  @ApiProperty({ enum: [...historyVisitStatuses] })
  status!: HistoryVisit["status"];
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty({ format: "date-time", nullable: true, type: String })
  closedAt!: string | null;
}

class HistoryAssociationItem implements HistoryAssociation {
  @ApiProperty() id!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty({ enum: ["person", "organization"] })
  customerKind!: HistoryAssociation["customerKind"];
  @ApiProperty() customerName!: string;
  @ApiProperty() customerDeleted!: boolean;
  @ApiProperty() vehicleId!: string;
  @ApiProperty() plate!: string;
  @ApiProperty() vehicleDeleted!: boolean;
  @ApiProperty({ format: "date-time" }) validFrom!: string;
  @ApiProperty({ format: "date-time", nullable: true, type: String }) validTo!:
    | string
    | null;
}

class HistoryVisitList {
  @ApiProperty({ type: [HistoryVisitItem] }) items!: HistoryVisitItem[];
}

class HistoryAssociationList {
  @ApiProperty({ type: [HistoryAssociationItem] })
  items!: HistoryAssociationItem[];
}

function HistoryPage() {
  return applyDecorators(
    Header("Cache-Control", "no-store"),
    ApiParam({ name: "id", type: String, description: "Decimal subject ID" }),
    ApiQuery({
      name: "limit",
      required: false,
      schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
    }),
    ApiQuery({
      name: "offset",
      required: false,
      schema: { type: "integer", minimum: 0, maximum: 1000000, default: 0 },
    }),
  );
}

function VisitHistory(subject: "customer" | "vehicle") {
  return applyDecorators(
    HistoryPage(),
    ApiOkResponse({
      type: HistoryVisitList,
      description: `Requires ${subject}.read, visit.read and history.read. Tenant-wide visits for this ${subject} at their actual service locations, newest first. Use visit detail, operations and timeline routes to drill down.`,
    }),
    ApiQuery({
      name: "locationId",
      required: false,
      type: String,
      description: "Actual service location ID",
    }),
    ApiQuery({
      name: "status",
      required: false,
      enum: [...historyVisitStatuses],
    }),
    ApiQuery({
      name: "from",
      required: false,
      schema: { type: "string", format: "date-time" },
      description: "Inclusive visit creation time with explicit UTC offset",
    }),
    ApiQuery({
      name: "to",
      required: false,
      schema: { type: "string", format: "date-time" },
      description: "Exclusive visit creation time with explicit UTC offset",
    }),
  );
}

function AssociationHistory() {
  return applyDecorators(
    HistoryPage(),
    ApiOkResponse({
      type: HistoryAssociationList,
      description:
        "Requires customer.read, vehicle.read and history.read. Effective-dated associations, newest first, with display identity for deleted references.",
    }),
    ApiQuery({
      name: "state",
      required: false,
      enum: [...associationStates],
      description: "Omit for all links; current links have no end time",
    }),
  );
}

function selection(headers: Record<string, string>, res: Response) {
  return visitReadSelection(
    headers.authorization,
    headers["x-tenant-id"],
    headers["x-location-id"],
    res,
  );
}

@ApiTags("service history")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({
  type: ErrorResponse,
  description:
    "Customer or vehicle is missing, deleted or outside the selected tenant",
})
@Controller()
export class ServiceHistoryController {
  constructor(
    @Inject(SERVICE_HISTORY_READER)
    private readonly reader: ServiceHistoryReader,
  ) {}

  @Get("customers/:id/history/visits")
  @VisitHistory("customer")
  customerVisits(
    @Headers() headers: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return mapVisitReadErrors(async () => ({
      items: await this.reader.visits(
        selection(headers, res),
        { kind: "customer", id: decimalId(id) },
        visitHistoryFilter(query),
      ),
    }));
  }

  @Get("vehicles/:id/history/visits")
  @VisitHistory("vehicle")
  vehicleVisits(
    @Headers() headers: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return mapVisitReadErrors(async () => ({
      items: await this.reader.visits(
        selection(headers, res),
        { kind: "vehicle", id: decimalId(id) },
        visitHistoryFilter(query),
      ),
    }));
  }

  @Get("customers/:id/history/associations")
  @AssociationHistory()
  customerAssociations(
    @Headers() headers: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return mapVisitReadErrors(async () => ({
      items: await this.reader.associations(
        selection(headers, res),
        { kind: "customer", id: decimalId(id) },
        associationHistoryFilter(query),
      ),
    }));
  }

  @Get("vehicles/:id/history/associations")
  @AssociationHistory()
  vehicleAssociations(
    @Headers() headers: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return mapVisitReadErrors(async () => ({
      items: await this.reader.associations(
        selection(headers, res),
        { kind: "vehicle", id: decimalId(id) },
        associationHistoryFilter(query),
      ),
    }));
  }
}

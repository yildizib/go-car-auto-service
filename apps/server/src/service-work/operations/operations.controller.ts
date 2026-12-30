import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AddPartRequestSchema,
  CreateOperationRequestSchema,
  ErrorResponseSchema,
  OperationListSchema,
  OperationViewSchema,
  TemplateSuggestionsSchema,
  UpdateChecklistItemRequestSchema,
  UpdateOperationRequestSchema,
  VoidRequestSchema,
  type CreateOperationRequest,
  type OperationList,
  type OperationView,
  type TemplateSuggestions,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import {
  CurrentActor,
  RequireActiveLocation,
  RequirePermissions,
  Tx,
  type Actor,
} from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { OperationsService } from './operations.service.js';

/** A union cannot be a base class type, so only `kind` is typed here; the pipe still validates the whole union. */
class CreateOperationDto extends (createZodDto(
  CreateOperationRequestSchema,
) as unknown as new () => { kind: CreateOperationRequest['kind'] }) {}
class UpdateOperationDto extends createZodDto(UpdateOperationRequestSchema) {}
class VoidDto extends createZodDto(VoidRequestSchema) {}
class UpdateItemDto extends createZodDto(UpdateChecklistItemRequestSchema) {}
class AddPartDto extends createZodDto(AddPartRequestSchema) {}
class OperationViewDto extends createZodDto(OperationViewSchema) {}
class OperationListDto extends createZodDto(OperationListSchema) {}
class SuggestionsDto extends createZodDto(TemplateSuggestionsSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('service-work')
@Controller('visits/:id')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('operations')
  @RequirePermissions('visit.read')
  @ApiOperation({ operationId: 'listOperations', summary: 'Operations of a visit' })
  @ApiResponse({ status: 200, type: OperationListDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  list(@Tx() tx: Transaction, @Param('id', ParseUUIDPipe) id: string): Promise<OperationList> {
    return this.operations.list(tx, id);
  }

  @Get('template-suggestions')
  @RequirePermissions('visit.read')
  @ApiOperation({
    operationId: 'getTemplateSuggestions',
    summary: 'Published templates for a visit, with the one nearest to its odometer reading',
  })
  @ApiResponse({ status: 200, type: SuggestionsDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  suggestions(
    @Tx() tx: Transaction,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TemplateSuggestions> {
    return this.operations.suggestions(tx, id);
  }

  @Post('operations')
  @RequirePermissions('operation.create')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'createOperation', summary: 'Add a maintenance or free operation' })
  @ApiResponse({ status: 201, type: OperationViewDto })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'wrong_location or missing key' })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'visit_not_open or template_unavailable',
  })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateOperationDto,
  ): Promise<OperationView> {
    if (body.kind === 'maintenance' && !actor.permissions.has('checklist.apply')) {
      throw new ForbiddenException({ code: 'forbidden', missing: ['checklist.apply'] });
    }
    return this.operations.create(tx, actor, id, body as unknown as CreateOperationRequest);
  }

  @Patch('operations/:opId')
  @RequirePermissions('operation.update_open')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'updateOperation', summary: 'Change the note or free title' })
  @ApiResponse({ status: 200, type: OperationViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, operation_voided' })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('opId', ParseUUIDPipe) opId: string,
    @Body() body: UpdateOperationDto,
  ): Promise<OperationView> {
    return this.operations.update(tx, actor, id, opId, body);
  }

  @Post('operations/:opId/void')
  @HttpCode(200)
  @RequirePermissions('operation.void_open')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'voidOperation', summary: 'Void an operation' })
  @ApiResponse({ status: 200, type: OperationViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, operation_voided' })
  voidOperation(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('opId', ParseUUIDPipe) opId: string,
    @Body() body: VoidDto,
  ): Promise<OperationView> {
    return this.operations.void(tx, actor, id, opId, body);
  }

  @Patch('operations/:opId/items/:itemId')
  @RequirePermissions('checklist.update')
  @RequireActiveLocation()
  @ApiOperation({
    operationId: 'updateChecklistItem',
    summary: 'Set the state of a checklist item',
  })
  @ApiResponse({ status: 200, type: OperationViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, operation_voided' })
  updateItem(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('opId', ParseUUIDPipe) opId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: UpdateItemDto,
  ): Promise<OperationView> {
    return this.operations.updateItem(tx, actor, id, opId, itemId, body);
  }

  @Post('operations/:opId/parts')
  @RequirePermissions('operation.update_open')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'addOperationPart', summary: 'Record a replaced part' })
  @ApiResponse({ status: 201, type: OperationViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'operation_voided' })
  addPart(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('opId', ParseUUIDPipe) opId: string,
    @Body() body: AddPartDto,
  ): Promise<OperationView> {
    return this.operations.addPart(tx, actor, id, opId, body);
  }

  @Post('operations/:opId/parts/:partId/void')
  @HttpCode(200)
  @RequirePermissions('operation.update_open')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'voidOperationPart', summary: 'Void a recorded part' })
  @ApiResponse({ status: 200, type: OperationViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, operation_voided' })
  voidPart(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('opId', ParseUUIDPipe) opId: string,
    @Param('partId', ParseUUIDPipe) partId: string,
    @Body() body: VoidDto,
  ): Promise<OperationView> {
    return this.operations.voidPart(tx, actor, id, opId, partId, body);
  }
}

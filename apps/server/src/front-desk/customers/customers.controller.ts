import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateCustomerRequestSchema,
  CreateCustomerResponseSchema,
  CustomerSearchResultSchema,
  CustomerViewSchema,
  ErrorResponseSchema,
  SearchQuerySchema,
  UpdateCustomerRequestSchema,
  type CreateCustomerResponse,
  type CustomerSearchResult,
  type CustomerView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { CustomersService } from './customers.service.js';

class CreateCustomerDto extends createZodDto(CreateCustomerRequestSchema) {}
class UpdateCustomerDto extends createZodDto(UpdateCustomerRequestSchema) {}
class CustomerViewDto extends createZodDto(CustomerViewSchema) {}
class CreateCustomerResponseDto extends createZodDto(CreateCustomerResponseSchema) {}
class CustomerSearchResultDto extends createZodDto(CustomerSearchResultSchema) {}
class SearchQueryDto extends createZodDto(SearchQuerySchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customer.read')
  @ApiOperation({ operationId: 'searchCustomers', summary: 'Search customers (at most 20)' })
  @ApiResponse({ status: 200, type: [CustomerSearchResultDto] })
  search(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Query() query: SearchQueryDto,
  ): Promise<CustomerSearchResult[]> {
    return this.customers.search(tx, actor, query.q);
  }

  @Post()
  @RequirePermissions('customer.create')
  @ApiOperation({ operationId: 'createCustomer', summary: 'Register a customer' })
  @ApiResponse({ status: 201, type: CreateCustomerResponseDto })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateCustomerDto,
  ): Promise<CreateCustomerResponse> {
    return this.customers.create(tx, actor, body);
  }

  @Get(':id')
  @RequirePermissions('customer.read')
  @ApiOperation({ operationId: 'getCustomer', summary: 'Read a customer' })
  @ApiResponse({ status: 200, type: CustomerViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  get(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerView> {
    return this.customers.get(tx, actor, id);
  }

  @Patch(':id')
  @RequirePermissions('customer.update')
  @ApiOperation({ operationId: 'updateCustomer', summary: 'Change a customer' })
  @ApiResponse({ status: 200, type: CustomerViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, has_open_visit' })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomerDto,
  ): Promise<CustomerView> {
    return this.customers.update(tx, actor, id, body);
  }
}

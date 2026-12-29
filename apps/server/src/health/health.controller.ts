import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HealthResponseSchema, type HealthResponse } from '@ge/contracts';
import type { FastifyReply } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { Public } from '../auth/staff/permissions.decorator.js';
import { HealthService } from './health.service.js';

class HealthResponseDto extends createZodDto(HealthResponseSchema) {}

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ operationId: 'getHealth', summary: 'Liveness and database reachability' })
  @ApiResponse({ status: 200, type: HealthResponseDto, description: 'Service and database are up' })
  @ApiResponse({ status: 503, type: HealthResponseDto, description: 'Database is unreachable' })
  async get(@Res({ passthrough: true }) reply: FastifyReply): Promise<HealthResponse> {
    const result = await this.health.check();
    void reply.status(result.httpStatus);
    return result.body;
  }
}

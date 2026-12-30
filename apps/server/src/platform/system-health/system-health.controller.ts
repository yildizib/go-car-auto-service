import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorResponseSchema, SystemHealthSchema, type SystemHealth } from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { PlatformRoute } from '../../auth/staff/permissions.decorator.js';
import { SystemHealthService } from './system-health.service.js';

class SystemHealthDto extends createZodDto(SystemHealthSchema) {}
class SystemHealthErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('platform-system-health')
@PlatformRoute()
@Controller('platform/system-health')
export class SystemHealthController {
  constructor(private readonly health: SystemHealthService) {}

  @Get()
  @ApiOperation({
    operationId: 'getSystemHealth',
    summary: 'Backup, off-site copy and disk status reported by the backup jobs',
  })
  @ApiResponse({ status: 200, type: SystemHealthDto })
  @ApiResponse({ status: 401, type: SystemHealthErrorDto })
  get(): Promise<SystemHealth> {
    return this.health.read(new Date());
  }
}

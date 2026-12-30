import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorResponseSchema, HomeSummarySchema, type HomeSummary } from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequireActiveLocation, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { HomeSummaryService } from './home-summary.service.js';

class HomeSummaryDto extends createZodDto(HomeSummarySchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('home')
export class HomeController {
  constructor(private readonly home: HomeSummaryService) {}

  @Get('summary')
  @RequireActiveLocation()
  @ApiOperation({
    operationId: 'getHomeSummary',
    summary: 'Counts and short lists for the home screen; each section needs its own read key',
  })
  @ApiResponse({ status: 200, type: HomeSummaryDto })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'no_active_location' })
  summary(@Tx() tx: Transaction, @CurrentActor() actor: Actor): Promise<HomeSummary> {
    return this.home.summary(tx, actor);
  }
}

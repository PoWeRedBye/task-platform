import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Public } from '../common/decorators/public.decorator.js';
import { HealthResponseDto, HealthStatus } from '../dto/response/index.js';

/**
 * Liveness check: answers without touching the database so it stays cheap and
 * fast for deploy smoke tests. In Lambda, uptime is the age of the current
 * execution environment, not of the whole deployment.
 */
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    operationId: 'getHealth',
    summary: 'Liveness check (does not touch the database)',
  })
  @ApiOkResponse({ type: HealthResponseDto })
  check(): HealthResponseDto {
    return { status: HealthStatus.Ok, uptime: Math.floor(process.uptime()) };
  }
}

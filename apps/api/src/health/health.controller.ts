import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@task-platform/shared';

/**
 * Liveness check: answers without touching the database so it stays cheap and
 * fast for deploy smoke tests. In Lambda, uptime is the age of the current
 * execution environment, not of the whole deployment.
 */
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok', uptime: Math.floor(process.uptime()) };
  }
}

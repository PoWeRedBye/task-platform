import type { OnModuleDestroy } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';

import type { ServiceConfig } from '@task-platform/nest-common';
import { APP_CONFIG, JsonLogger } from '@task-platform/nest-common';

import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Single PrismaClient per process, talking to PostgreSQL through the `pg` driver adapter (one
 * connection pool). The pool connects lazily on the first query, so a database outage degrades
 * requests to 503 instead of failing startup.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: ServiceConfig, logger: JsonLogger) {
    super({
      adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
      log: config.PRISMA_LOG_QUERIES ? [{ emit: 'event', level: 'query' }] : [],
      errorFormat: 'minimal',
    });
    if (config.PRISMA_LOG_QUERIES) {
      this.$on('query' as never, (event: { duration: number; target: string }) => {
        logger.debug('prisma query', { durationMs: event.duration, target: event.target });
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

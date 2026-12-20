import type { OnModuleDestroy } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';

import { JsonLogger } from '../common/logging/index.js';
import type { AppConfig } from '../env-config.js';
import { APP_CONFIG } from '../env-config.js';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Single PrismaClient per process. In Lambda the Nest app (and therefore this
 * client and its connection pool) is created once per execution environment and
 * reused across warm invocations. The client connects lazily on the first query,
 * so a database outage degrades requests to 503 instead of failing the cold start.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig, logger: JsonLogger) {
    super({
      datasources: { db: { url: config.DATABASE_URL } },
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

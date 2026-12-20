import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AuthGuard } from './common/guards/index.js';
import { JsonLogger } from './common/logging/index.js';
import { HealthController, TasksController } from './controllers/index.js';
import { PrismaModule } from './database/index.js';
import type { AppConfig } from './env-config.js';
import { APP_CONFIG } from './env-config.js';
import { PrismaTasksRepository, TasksRepository } from './repository/index.js';
import { AccessTokenVerifier, CognitoAccessTokenVerifier, TasksService } from './services/index.js';

@Module({})
export class AppModule {
  /** Config and logger are created before Nest starts, so they are passed in, not discovered. */
  static forRoot(config: AppConfig, logger: JsonLogger): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule],
      controllers: [HealthController, TasksController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: JsonLogger, useValue: logger },
        TasksService,
        // One verifier per execution environment: it caches the pool's JWKS after the first request.
        { provide: AccessTokenVerifier, useValue: new CognitoAccessTokenVerifier(config) },
        // Every route requires a valid access token unless marked @Public().
        { provide: APP_GUARD, useClass: AuthGuard },
        // The abstract class is the DI token; swap the implementation here (tests use an in-memory one).
        { provide: TasksRepository, useClass: PrismaTasksRepository },
      ],
      exports: [APP_CONFIG, JsonLogger],
    };
  }
}

import { type DynamicModule, Module } from '@nestjs/common';

import { JsonLogger } from './common/json-logger.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';
import { HealthController } from './health/health.controller.js';
import { TasksModule } from './tasks/tasks.module.js';

@Module({})
export class AppModule {
  /** Config and logger are created before Nest starts, so they are passed in, not discovered. */
  static forRoot(config: AppConfig, logger: JsonLogger): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [TasksModule],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: JsonLogger, useValue: logger },
      ],
      exports: [APP_CONFIG, JsonLogger],
    };
  }
}

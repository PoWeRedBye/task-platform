import { Test } from '@nestjs/testing';

import { InMemoryTasksRepository } from '../test/support/fakes.js';
import { TEST_ENV } from '../test/support/test-env.js';
import { AppModule } from './app.module.js';
import { JsonLogger } from './common/logging/json-logger.js';
import { loadConfig } from './env-config.js';
import { TasksRepository } from './repository/tasks.repository.js';
import { buildOpenApiDocument } from './swagger.js';

describe('buildOpenApiDocument', () => {
  it('describes every endpoint and its DTO schemas', async () => {
    const config = loadConfig(TEST_ENV);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config, new JsonLogger('error', () => undefined))],
    })
      .overrideProvider(TasksRepository)
      .useValue(new InMemoryTasksRepository())
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });

    const document = buildOpenApiDocument(app);
    await app.close();

    expect(Object.keys(document.paths).sort((a, b) => a.localeCompare(b))).toEqual([
      '/health',
      '/tasks',
      '/tasks/{id}',
    ]);
    expect(
      Object.keys(document.components?.schemas ?? {}).sort((a, b) => a.localeCompare(b)),
    ).toEqual([
      'ApiErrorResponseDto',
      'CreateTaskRequestDto',
      'HealthResponseDto',
      'HealthStatus',
      'TaskResponseDto',
      'ValidationIssueDto',
    ]);
  });
});

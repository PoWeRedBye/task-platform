import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import { captureLogs } from '@task-platform/nest-common/testing';

import { TEST_ENV } from '../test/support/test-env.js';
import { createApp } from './create-app.js';

/** The real application wiring (config, logger, module); no route here touches the database. */
describe('createApp', () => {
  let app: NestExpressApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function start(env: Record<string, string> = {}) {
    const created = await createApp({ ...TEST_ENV, ...env });
    app = created.app;
    await app.init();
    return created;
  }

  it('builds the configured app with a logger at the configured level', async () => {
    const { config, logger } = await start({ LOG_LEVEL: 'warn' });

    expect(config.LOG_LEVEL).toBe('warn');
    expect(logger.isEnabled('info')).toBe(false);
    expect(logger.isEnabled('warn')).toBe(true);
  });

  it('serves the public health check without x-powered-by and with a request id', async () => {
    captureLogs();
    const { app: started } = await start();

    const response = await request(started.getHttpServer()).get('/health').expect(200);

    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
  });

  it('rejects bodies over 10 kB before authentication, in the error contract', async () => {
    captureLogs();
    const { app: started } = await start();

    const response = await request(started.getHttpServer())
      .post('/groups')
      .send({ name: 'x'.repeat(11 * 1024) })
      .expect(413);

    expect(response.body).toMatchObject({ statusCode: 413, error: 'Payload Too Large' });
  });

  it('protects the identity routes with the auth guard', async () => {
    captureLogs();
    const { app: started } = await start();
    await request(started.getHttpServer()).get('/me').expect(401);
    await request(started.getHttpServer()).post('/groups').send({ name: 'Team' }).expect(401);
  });
});

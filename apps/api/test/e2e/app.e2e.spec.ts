import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../src/app.module.js';
import {
  DatabaseUnavailableError,
  IdentityProviderUnavailableError,
} from '../../src/common/errors/index.js';
import { JsonLogger } from '../../src/common/logging/index.js';
import { configureApp } from '../../src/create-app.js';
import { loadConfig } from '../../src/env-config.js';
import { TasksRepository } from '../../src/repository/index.js';
import { AccessTokenVerifier } from '../../src/services/index.js';
import { FakeAccessTokenVerifier, InMemoryTasksRepository, captureLogs } from '../support/fakes.js';
import { TEST_ENV } from '../support/test-env.js';

/**
 * Full HTTP stack (routing, body parsing, validation, filters, logging) with the
 * persistence port replaced by an in-memory fake: no database required.
 */
describe('API (e2e, in-memory repository)', () => {
  let app: NestExpressApplication;
  let repository: InMemoryTasksRepository;
  let verifier: FakeAccessTokenVerifier;
  let logs: ReturnType<typeof captureLogs>;

  beforeEach(async () => {
    repository = new InMemoryTasksRepository();
    verifier = new FakeAccessTokenVerifier();
    logs = captureLogs();
    const logger = new JsonLogger('info');
    const config = loadConfig(TEST_ENV);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config, logger)],
    })
      .overrideProvider(TasksRepository)
      .useValue(repository)
      .overrideProvider(AccessTokenVerifier)
      .useValue(verifier)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      logger: false,
    });
    configureApp(app, logger);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  /** Requests as a signed-in user (the fake verifier accepts `test.<id>` tokens). */
  const api = (user = 'alice') =>
    request.agent(app.getHttpServer()).set('authorization', `Bearer test.${user}`);

  it('GET /health returns status and integer uptime', async () => {
    const response = await http().get('/health').expect(200);
    expect(response.body).toEqual({ status: 'ok', uptime: expect.any(Number) as unknown });
    expect(Number.isInteger((response.body as { uptime: number }).uptime)).toBe(true);
  });

  it('GET /tasks returns [] when empty', async () => {
    await api().get('/tasks').expect(200).expect([]);
  });

  it('POST /tasks creates a trimmed task and GET /tasks lists it', async () => {
    const created = await api().post('/tasks').send({ title: '  Plan sprint ' }).expect(201);
    expect(created.body).toEqual({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      ) as unknown,
      title: 'Plan sprint',
      createdAt: expect.any(String) as unknown,
    });

    const list = await api().get('/tasks').expect(200);
    expect(list.body).toEqual([created.body]);
  });

  it('GET /tasks pages through all tasks newest first, each exactly once', async () => {
    for (const title of ['one', 'two', 'three', 'four', 'five']) {
      await api().post('/tasks').send({ title }).expect(201);
    }
    const pages: string[][] = [];
    let cursor: string | undefined;
    do {
      const query: Record<string, string> = cursor ? { limit: '2', cursor } : { limit: '2' };
      const page = await api().get('/tasks').query(query).expect(200);
      pages.push((page.body as { title: string }[]).map((task) => task.title));
      cursor = page.headers['x-next-cursor'];
    } while (cursor);

    expect(pages).toEqual([['five', 'four'], ['three', 'two'], ['one']]);
  });

  it('GET /tasks returns 20 tasks by default and no cursor on the last page', async () => {
    for (let n = 0; n < 21; n += 1) {
      await api()
        .post('/tasks')
        .send({ title: `task ${String(n)}` })
        .expect(201);
    }
    const first = await api().get('/tasks').expect(200);
    expect(first.body).toHaveLength(20);
    const last = await api()
      .get('/tasks')
      .query({ cursor: first.headers['x-next-cursor'] as string })
      .expect(200);
    expect(last.body).toEqual([expect.objectContaining({ title: 'task 0' })]);
    expect(last.headers['x-next-cursor']).toBeUndefined();
  });

  it.each([
    ['a limit of 0', { limit: '0' }, 'limit'],
    ['a limit above 100', { limit: '101' }, 'limit'],
    ['a forged cursor', { cursor: 'forged' }, 'cursor'],
  ])('GET /tasks rejects %s with 400', async (_label, query, path) => {
    const response = await api().get('/tasks').query(query).expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
      issues: [expect.objectContaining({ path })],
    });
  });

  it.each([
    ['empty title', { title: '' }],
    ['whitespace title', { title: '   ' }],
    ['numeric title', { title: 5 }],
    ['missing title', {}],
  ])('POST /tasks rejects %s with 400 and issue details', async (_label, body) => {
    const response = await api().post('/tasks').send(body).expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      issues: [expect.objectContaining({ path: 'title' })],
    });
    expect(repository.tasks).toHaveLength(0);
  });

  it('POST /tasks rejects malformed JSON with 400', async () => {
    const response = await api()
      .post('/tasks')
      .set('content-type', 'application/json')
      .send('{"title":')
      .expect(400);
    expect(response.body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
  });

  it('POST /tasks rejects bodies above the size limit with 413', async () => {
    await api()
      .post('/tasks')
      .send({ title: 'x'.repeat(20_000) })
      .expect(413);
  });

  it('returns 503 without internals when the database is unavailable', async () => {
    repository.failWith = new DatabaseUnavailableError({
      cause: new Error('postgresql://user:pw@host down'),
    });
    const response = await api().get('/tasks').expect(503);
    expect(response.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Service temporarily unavailable',
    });
    expect(JSON.stringify(response.body)).not.toContain('postgresql');
  });

  it('returns 500 with a generic message for unexpected errors', async () => {
    repository.failWith = new Error('stack trace material');
    const response = await api().post('/tasks').send({ title: 'x' }).expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
  });

  it('DELETE /tasks/:id removes the task and returns 204 without a body', async () => {
    const created = await api().post('/tasks').send({ title: 'Remove me' }).expect(201);
    const { id } = created.body as { id: string };

    const response = await api().delete(`/tasks/${id}`).expect(204);
    expect(response.text).toBe('');
    await api().get('/tasks').expect(200).expect([]);
  });

  it('DELETE /tasks/:id returns 404 for an unknown or already deleted task', async () => {
    const response = await api().delete('/tasks/01946b26-e0a6-7a2c-8bc8-72127ed90200').expect(404);
    expect(response.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Task not found',
    });
  });

  it('DELETE /tasks/:id rejects malformed ids with 400 before touching the database', async () => {
    repository.failWith = new Error('must not be called');
    const response = await api().delete('/tasks/not-an-object-id').expect(400);
    expect(response.body).toMatchObject({ statusCode: 400, message: 'Validation failed' });
  });

  it('DELETE /tasks/:id returns 503 when the database is unavailable', async () => {
    repository.failWith = new DatabaseUnavailableError();
    await api().delete('/tasks/01946b26-e0a6-7a2c-8bc8-72127ed90200').expect(503);
  });

  it('returns 404 in the API error shape for unknown routes', async () => {
    const response = await http().get('/does-not-exist').expect(404);
    expect(response.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
  });

  it('logs one structured line per request without bodies or query strings', async () => {
    await api().post('/tasks?apiKey=secret').send({ title: 'private title' }).expect(201);
    const requestLogs = logs.lines.filter((line) => line.type === 'request');
    expect(requestLogs).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/tasks',
        statusCode: 201,
        durationMs: expect.any(Number) as unknown,
      }),
    ]);
    expect(JSON.stringify(logs.lines)).not.toMatch(/secret|private title/);
  });

  it('does not advertise the framework', async () => {
    const response = await http().get('/health');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  describe('authentication and ownership', () => {
    it('GET /health stays public', async () => {
      await http().get('/health').expect(200);
    });

    it.each([
      ['no Authorization header', undefined, 'Authentication required'],
      ['a non-bearer scheme', 'Basic dXNlcjpwdw==', 'Authentication required'],
      ['an invalid token', 'Bearer forged-token', 'Invalid or expired access token'],
    ])('rejects %s with 401 in the API error shape', async (_label, header, message) => {
      const call = http().get('/tasks');
      if (header) void call.set('authorization', header);
      const response = await call.expect(401);
      expect(response.body).toEqual({ statusCode: 401, error: 'Unauthorized', message });
    });

    it('rejects writes without a token before touching the database', async () => {
      repository.failWith = new Error('must not be called');
      await http().post('/tasks').send({ title: 'x' }).expect(401);
      await http().delete('/tasks/01946b26-e0a6-7a2c-8bc8-72127ed90200').expect(401);
    });

    it("lists only the caller's own tasks", async () => {
      await api('alice').post('/tasks').send({ title: 'alice task' }).expect(201);
      await api('bob').post('/tasks').send({ title: 'bob task' }).expect(201);

      const alice = await api('alice').get('/tasks').expect(200);
      expect((alice.body as { title: string }[]).map((task) => task.title)).toEqual(['alice task']);
      const bob = await api('bob').get('/tasks').expect(200);
      expect((bob.body as { title: string }[]).map((task) => task.title)).toEqual(['bob task']);
    });

    it("a cursor from another user's list still pages only the caller's own tasks", async () => {
      // Bob's task is older than the cursor, so the cursor position is valid for his list too.
      await api('bob').post('/tasks').send({ title: 'bob task' }).expect(201);
      for (const title of ['alice 1', 'alice 2']) {
        await api('alice').post('/tasks').send({ title }).expect(201);
      }
      const alicePage = await api('alice').get('/tasks').query({ limit: '1' }).expect(200);
      const cursor = alicePage.headers['x-next-cursor'] as string;

      const bob = await api('bob').get('/tasks').query({ cursor }).expect(200);
      expect((bob.body as { title: string }[]).map((task) => task.title)).toEqual(['bob task']);
    });

    it("cannot delete another user's task: 404 and the task survives", async () => {
      const created = await api('alice').post('/tasks').send({ title: 'keep me' }).expect(201);
      const { id } = created.body as { id: string };

      const response = await api('bob').delete(`/tasks/${id}`).expect(404);
      expect(response.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Task not found',
      });

      const alice = await api('alice').get('/tasks').expect(200);
      expect(alice.body).toEqual([created.body]);
    });

    it('does not expose the owner id in responses', async () => {
      const created = await api('alice').post('/tasks').send({ title: 'x' }).expect(201);
      expect(created.body).not.toHaveProperty('ownerId');
    });

    it('returns 503 when the signing keys cannot be loaded', async () => {
      verifier.failWith = new IdentityProviderUnavailableError();
      const response = await api().get('/tasks').expect(503);
      expect(response.body).toEqual({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Service temporarily unavailable',
      });
    });
  });

  describe('request tracing', () => {
    it('returns a request id and stamps every log line of the request with it', async () => {
      repository.failWith = new Error('stack trace material');
      const response = await api('alice').post('/tasks').send({ title: 'x' }).expect(500);

      const requestId = response.headers['x-request-id'];
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      const lines = logs.lines.filter((line) => line.requestId === requestId);
      expect(lines.map((line) => line.level)).toEqual(['error', 'info']);
      expect(lines).toEqual([
        expect.objectContaining({ level: 'error', userId: 'alice' }),
        expect.objectContaining({ type: 'request', statusCode: 500, userId: 'alice' }),
      ]);
    });

    it('gives every request its own id', async () => {
      const first = await http().get('/health');
      const second = await http().get('/health');
      expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
    });
  });
});

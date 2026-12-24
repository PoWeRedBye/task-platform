import { Body, Controller, Module, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';

import { JsonLogger } from '../logging/index.js';
import { captureLogs } from '../testing/index.js';
import { configureApp } from './configure-app.js';

class EchoRequestDto {
  @IsString({ message: 'text must be a string' })
  text!: string;
}

@Controller('echo')
class EchoController {
  @Post()
  echo(@Body() body: EchoRequestDto): EchoRequestDto {
    return body;
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

/** The shared HTTP stack on a minimal app: one route with a validated body. */
describe('configureApp', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [EchoModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app, new JsonLogger('info'));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('answers with a request id, without x-powered-by, and strips unknown properties', async () => {
    const response = await request(app.getHttpServer())
      .post('/echo')
      .send({ text: 'hi', extra: true })
      .expect(201);

    expect(response.body).toEqual({ text: 'hi' });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects an invalid body with the common error shape', async () => {
    const response = await request(app.getHttpServer()).post('/echo').send({ text: 5 }).expect(400);

    expect(response.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      issues: [{ path: 'text', message: 'text must be a string' }],
    });
  });

  it('rejects bodies over 10 kB with 413 in the common error shape', async () => {
    const response = await request(app.getHttpServer())
      .post('/echo')
      .send({ text: 'x'.repeat(11 * 1024) })
      .expect(413);

    expect(response.body).toMatchObject({ statusCode: 413, error: 'Payload Too Large' });
  });

  it('writes one request log line with the request id', async () => {
    const logs = captureLogs();

    const response = await request(app.getHttpServer()).post('/echo').send({ text: 'hi' });

    await new Promise((resolve) => setImmediate(resolve));
    expect(logs.lines).toContainEqual(
      expect.objectContaining({
        type: 'request',
        method: 'POST',
        path: '/echo',
        statusCode: 201,
        requestId: response.headers['x-request-id'],
      }),
    );
  });
});

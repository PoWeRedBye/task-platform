import { jest } from '@jest/globals';
import type { Context, LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';

/**
 * A fresh copy of the handler module, as in a new execution environment: module state (the
 * cached app) starts empty and the init-phase prewarm runs with the current process.env.
 */
async function coldStart(): Promise<FunctionUrlHandler> {
  jest.resetModules();
  const module = await import('./lambda.js');
  return module.handler;
}

type FunctionUrlHandler = (typeof import('./lambda.js'))['handler'];
let handler: FunctionUrlHandler;

type LambdaFunctionURLResultObject = Exclude<LambdaFunctionURLResult, string>;

function functionUrlEvent(method: string, path: string, body?: unknown): LambdaFunctionURLEvent {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: { 'content-type': 'application/json', host: 'example.lambda-url.eu-north-1.on.aws' },
    requestContext: {
      accountId: 'anonymous',
      apiId: 'example',
      domainName: 'example.lambda-url.eu-north-1.on.aws',
      domainPrefix: 'example',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.1', userAgent: 'jest' },
      requestId: 'req-1',
      routeKey: '$default',
      stage: '$default',
      time: '19/Dec/2026:00:00:00 +0000',
      timeEpoch: 1_797_638_400_000,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
  };
}

const context = {
  awsRequestId: 'req-1',
  getRemainingTimeInMillis: () => 10_000,
} as unknown as Context;

async function invoke(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResultObject> {
  const result = await handler(event, context);
  if (typeof result === 'string') throw new Error('expected a structured Function URL response');
  return result;
}

describe('Lambda handler (Function URL events)', () => {
  const originalUrl = process.env.DATABASE_URL;
  const originalLogLevel = process.env.LOG_LEVEL;
  let stdout: jest.SpiedFunction<typeof process.stdout.write>;

  beforeEach(async () => {
    stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    handler = await coldStart();
  });

  afterEach(() => {
    process.env.DATABASE_URL = originalUrl;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    delete process.env.DATABASE_URL_PARAMETER;
    process.env.LOG_LEVEL = originalLogLevel;
    stdout.mockRestore();
  });

  it('serves GET /health through the Nest app', async () => {
    const result = await invoke(functionUrlEvent('GET', '/health'));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(String(result.body))).toEqual({
      status: 'ok',
      uptime: expect.any(Number) as unknown,
    });
  });

  it('reads the connection string from SSM once per execution environment', async () => {
    const connectionString = String(originalUrl);
    delete process.env.DATABASE_URL;
    process.env.DATABASE_URL_PARAMETER = '/task-platform/prod/database-url';
    handler = await coldStart();
    // Same module registry as the fresh handler, so the spy sits on the class it uses.
    const { SSMClient } = await import('@aws-sdk/client-ssm');
    const send = jest
      .spyOn(SSMClient.prototype, 'send')
      .mockResolvedValue({ Parameter: { Value: connectionString } } as never);

    expect((await invoke(functionUrlEvent('GET', '/health'))).statusCode).toBe(200);
    expect((await invoke(functionUrlEvent('GET', '/health'))).statusCode).toBe(200);

    expect(send).toHaveBeenCalledTimes(1);
    expect(process.env.DATABASE_URL).toBe(connectionString);
  });

  it('uses the Lambda request id as x-request-id', async () => {
    const result = await invoke(functionUrlEvent('GET', '/health'));
    expect(result.headers?.['x-request-id']).toBe('req-1');
  });

  it('logs one request line with the Lambda request id', async () => {
    process.env.LOG_LEVEL = 'info';
    handler = await coldStart();
    await invoke(functionUrlEvent('GET', '/health'));

    const requestLines = stdout.mock.calls
      .map(([chunk]) => String(chunk))
      .filter((line) => line.includes('"type":"request"'))
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(requestLines).toEqual([
      expect.objectContaining({
        message: 'request completed',
        requestId: 'req-1',
        path: '/health',
        statusCode: 200,
      }),
    ]);
  });

  it('requires a token for task routes, before validation or the database', async () => {
    // Real app wiring (Cognito verifier included): no token means no network call and no DB.
    const result = await invoke(functionUrlEvent('POST', '/tasks', { title: '' }));
    expect(result.statusCode).toBe(401);
    expect(JSON.parse(String(result.body))).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Authentication required',
    });
  });

  it('reuses the initialised app across warm invocations', async () => {
    await invoke(functionUrlEvent('GET', '/health'));
    process.env.DATABASE_URL = 'not-a-mongo-url';
    // Would fail if the app were rebuilt with the new (invalid) configuration.
    const result = await invoke(functionUrlEvent('GET', '/health'));
    expect(result.statusCode).toBe(200);
  });

  it('fails the invocation on invalid configuration and retries bootstrap next time', async () => {
    process.env.DATABASE_URL = 'not-a-mongo-url';
    await expect(invoke(functionUrlEvent('GET', '/health'))).rejects.toThrow(/DATABASE_URL/);

    process.env.DATABASE_URL = originalUrl;
    const result = await invoke(functionUrlEvent('GET', '/health'));
    expect(result.statusCode).toBe(200);
  });

  describe('prewarm (Lambda init phase)', () => {
    it('does nothing outside Lambda', async () => {
      process.env.DATABASE_URL = 'not-a-mongo-url';
      // Nothing was built at import, so the first invocation bootstraps with the invalid config.
      await expect(invoke(functionUrlEvent('GET', '/health'))).rejects.toThrow(/DATABASE_URL/);
    });

    it('builds the app ahead of the first invocation inside Lambda', async () => {
      process.env.AWS_LAMBDA_FUNCTION_NAME = 'task-platform-test';
      handler = await coldStart();
      process.env.DATABASE_URL = 'not-a-mongo-url';
      // Served by the app built during the init phase, before the config was broken.
      const result = await invoke(functionUrlEvent('GET', '/health'));
      expect(result.statusCode).toBe(200);
    });

    it('swallows a bootstrap failure and lets the first invocation retry', async () => {
      process.env.AWS_LAMBDA_FUNCTION_NAME = 'task-platform-test';
      process.env.DATABASE_URL = 'not-a-mongo-url';
      handler = await coldStart();

      process.env.DATABASE_URL = originalUrl;
      const result = await invoke(functionUrlEvent('GET', '/health'));
      expect(result.statusCode).toBe(200);
    });
  });
});

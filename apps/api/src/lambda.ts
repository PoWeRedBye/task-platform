import { configure as serverlessExpress } from '@codegenie/serverless-express';
import type { Context, Handler, LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';
import 'reflect-metadata';

import { runWithRequestContext } from './common/context/request-context.js';
import { createApp } from './create-app.js';

type FunctionUrlHandler = (
  event: LambdaFunctionURLEvent,
  context: Context,
) => Promise<LambdaFunctionURLResult>;

let server: Promise<Handler> | undefined;

async function bootstrap(): Promise<Handler> {
  const { app } = await createApp();
  await app.init();
  return serverlessExpress({ app: app.getHttpAdapter().getInstance() });
}

/** Builds the app once per execution environment; a failed bootstrap is retried on the next invocation. */
function getServer(): Promise<Handler> {
  server ??= bootstrap().catch((error: unknown) => {
    server = undefined;
    throw error;
  });
  return server;
}

/**
 * Builds the app during the Lambda init phase instead of on the first request, so a cold
 * request only pays for module loading that already happened. Only runs inside Lambda (or the
 * local emulator), never when tests import this module. A failure is swallowed here and
 * surfaces on the first invocation, which retries the bootstrap.
 */
export async function prewarm(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!env.AWS_LAMBDA_FUNCTION_NAME) return;
  await getServer().catch(() => undefined);
}

await prewarm();

/** Lambda entrypoint for Function URL (payload format 2.0) events. */
export const handler: FunctionUrlHandler = async (event, context) => {
  const proxy = await getServer();
  // Same id as Lambda's START/END/REPORT lines and the x-amzn-RequestId response header.
  return runWithRequestContext(
    { requestId: context.awsRequestId },
    async () => (await proxy(event, context, () => undefined)) as LambdaFunctionURLResult,
  );
};

/** Test-only: drops the cached app so each test starts from a cold state. */
export function resetForTests(): void {
  server = undefined;
}

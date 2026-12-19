import 'reflect-metadata';

import { configure as serverlessExpress } from '@codegenie/serverless-express';
import type { Context, Handler, LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';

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

/** Lambda entrypoint for Function URL (payload format 2.0) events. */
export const handler: FunctionUrlHandler = async (event, context) => {
  const proxy = await getServer();
  return (await proxy(event, context, () => undefined)) as LambdaFunctionURLResult;
};

/** Test-only: drops the cached app so each test starts from a cold state. */
export function resetForTests(): void {
  server = undefined;
}

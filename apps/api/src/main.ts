import 'reflect-metadata';

import { createApp } from './create-app.js';

/** Local development / container entrypoint. Lambda uses lambda.ts instead. */
async function bootstrap(): Promise<void> {
  const { app, config, logger } = await createApp();
  // In AWS, CORS is handled by the Lambda Function URL configuration. Enabling it
  // here as well would send duplicate Access-Control-* headers, which browsers reject.
  app.enableCors({ origin: config.CORS_ORIGINS, methods: ['GET', 'POST'] });
  await app.listen(config.PORT, '0.0.0.0');
  logger.info('api listening', { port: config.PORT });
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ level: 'error', message: 'startup failed', error: String(error) })}\n`,
  );
  process.exit(1);
});

import { SwaggerModule } from '@nestjs/swagger';
import 'reflect-metadata';

import { createApp } from './create-app.js';
import { buildOpenApiDocument } from './swagger.js';

/** Local development / container entrypoint. Lambda uses lambda.ts instead. */
async function bootstrap(): Promise<void> {
  const { app, config, logger } = await createApp();
  // In AWS, CORS is handled by the Lambda Function URL configuration. Enabling it
  // here as well would send duplicate Access-Control-* headers, which browsers reject.
  app.enableCors({
    origin: config.CORS_ORIGINS,
    methods: ['GET', 'POST', 'DELETE'],
    // Same as the Function URL CORS in Terraform: headers the web app reads.
    exposedHeaders: ['x-request-id', 'x-next-cursor'],
  });
  // Swagger UI for local development only; the Lambda image does not serve it.
  SwaggerModule.setup('docs', app, buildOpenApiDocument(app));
  await app.listen(config.PORT, '0.0.0.0');
  logger.info('api listening', {
    port: config.PORT,
    docs: `http://localhost:${String(config.PORT)}/docs`,
  });
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ level: 'error', message: 'startup failed', error: String(error) })}\n`,
  );
  process.exit(1);
});

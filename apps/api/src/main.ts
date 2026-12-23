import { SwaggerModule } from '@nestjs/swagger';
import 'reflect-metadata';

import { createApp } from './create-app.js';
import { buildOpenApiDocument } from './swagger.js';

/** Process entrypoint: the HTTP server. */
async function bootstrap(): Promise<void> {
  const { app, config, logger } = await createApp();
  app.enableCors({
    origin: config.CORS_ORIGINS,
    methods: ['GET', 'POST', 'DELETE'],
    // Response headers the web app reads.
    exposedHeaders: ['x-request-id', 'x-next-cursor'],
  });
  // Swagger UI at /docs.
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

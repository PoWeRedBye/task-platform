import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/** OpenAPI document of the API. Source of the generated client types in libs/api-types-generator. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Task Platform API')
    .setDescription('Create, list and delete tasks.')
    .setVersion('1.0.0')
    .build();
  return SwaggerModule.createDocument(app, config);
}

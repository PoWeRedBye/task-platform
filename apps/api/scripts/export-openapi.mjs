// Writes the API's OpenAPI document to a JSON file without starting a server or connecting
// to a database. Runs against the compiled output: `nest build` first (see package.json).
// Usage: node scripts/export-openapi.mjs <output.json>
import { NestFactory } from '@nestjs/core';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import 'reflect-metadata';

import { AppModule } from '../dist/app.module.js';
import { JsonLogger } from '../dist/common/logging/json-logger.js';
import { loadConfig } from '../dist/env-config.js';
import { buildOpenApiDocument } from '../dist/swagger.js';

const output = process.argv[2];
if (!output) {
  console.error('Usage: node scripts/export-openapi.mjs <output.json>');
  process.exit(1);
}

// Placeholder URL: Prisma connects lazily, so building the document never opens a connection.
const config = loadConfig({ DATABASE_URL: 'mongodb://localhost:27017/openapi-export' });
const app = await NestFactory.create(AppModule.forRoot(config, new JsonLogger('error')), {
  logger: false,
});
const document = buildOpenApiDocument(app);
await app.close();

const target = resolve(output);
await mkdir(dirname(target), { recursive: true });
await writeFile(target, `${JSON.stringify(document, null, 2)}\n`);
console.log(`OpenAPI document written to ${target}`);

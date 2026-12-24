import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Read by the Prisma CLI only (generate, migrate); the app passes DATABASE_URL to the pg adapter.
// Prisma 7 no longer reads .env itself. Variables already set (CI) win over the file.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` needs no database, so an unset DATABASE_URL only fails migrate commands.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});

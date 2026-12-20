// Bundles the compiled Lambda entrypoint (dist/lambda.js) into one minified ESM file.
//
// Why: on a cold start Node spent ~1.5 s resolving and parsing thousands of files from
// node_modules (NestJS, class-validator, swagger decorators, zod, rxjs). One pre-linked file
// loads several times faster. Input is tsc output, so decorator metadata is already emitted
// (esbuild cannot emit it from TypeScript itself).
//
// Output: dist/bundle/lambda.mjs (+ .map). Only the Prisma runtime stays external: it loads a
// native query engine by path and must remain a real package in node_modules.
// Measured (Docker, 0.3 vCPU like a 512 MB Lambda): module loading 1.5 s -> 0.5 s.
import { build } from 'esbuild';
import { copyFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = join(root, 'dist/bundle');

// class-validator's index loads every validator, including @IsPhoneNumber, which pulls in
// libphonenumber-js metadata (~300 KiB). The API does not validate phone numbers, so the bundle
// gets a stub that fails loudly if that decorator is ever used.
const stubLibphonenumber = {
  name: 'stub-libphonenumber',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^libphonenumber-js(\/.*)?$/ }, (args) => ({
      path: args.path,
      namespace: 'stub-libphonenumber',
    }));
    pluginBuild.onLoad({ filter: /.*/, namespace: 'stub-libphonenumber' }, () => ({
      contents: `export function parsePhoneNumber() {
  throw new Error('libphonenumber-js is not bundled into the Lambda: @IsPhoneNumber is unsupported');
}`,
      loader: 'js',
    }));
  },
};

const result = await build({
  plugins: [stubLibphonenumber],
  entryPoints: [join(root, 'dist/lambda.js')],
  outfile: join(outdir, 'lambda.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  // NestJS and class-validator read class and function names at runtime (DI errors, logger
  // contexts, validation metadata), so names must survive minification.
  keepNames: true,
  sourcemap: 'linked',
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  external: [
    '@prisma/client/runtime/*',
    // Optional NestJS integrations, loaded lazily only when used; this app uses none of them.
    '@nestjs/microservices',
    '@nestjs/microservices/*',
    '@nestjs/websockets',
    '@nestjs/websockets/*',
    '@fastify/*',
    'class-transformer/storage',
  ],
  // CommonJS dependencies bundled into ESM still call require(); give them a real one.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
});

// The generated Prisma client looks for its native engine next to itself (__dirname), which is
// now the bundle directory.
const prismaDir = join(root, 'dist/generated/prisma');
for (const file of readdirSync(prismaDir).filter((name) => name.startsWith('libquery_engine-'))) {
  copyFileSync(join(prismaDir, file), join(outdir, file));
}

const bytes = Object.values(result.metafile.outputs).find((o) => o.entryPoint)?.bytes ?? 0;
console.log(`Bundled dist/bundle/lambda.mjs (${(bytes / 1024).toFixed(0)} KiB)`);

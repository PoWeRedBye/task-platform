# syntax=docker/dockerfile:1.7
#
# AWS Lambda container image for the API (arm64 / Graviton).
# Build from the repository root:  docker build -f apps/api/Dockerfile -t task-platform-api .
#
# Base images are pinned by tag AND digest for reproducible builds. Update both together.
ARG NODE_BUILD_IMAGE=node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ARG LAMBDA_BASE_IMAGE=public.ecr.aws/lambda/nodejs:26@sha256:2d58cedb1f7e8006e034aafb31cc9321dedd3ebf8d9d35d47b0ace7a236a9136

# ---------------------------------------------------------------------------
# build: install workspace deps, generate Prisma client, compile, then produce
# a minimal runtime payload (bundle + Prisma runtime and engine).
# ---------------------------------------------------------------------------
FROM ${NODE_BUILD_IMAGE} AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1
WORKDIR /repo

# Manifests first so the dependency layer is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The pnpm version comes from "packageManager" in package.json (single source of truth).
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY libs/tsconfig libs/tsconfig
COPY libs/eslint-config/package.json libs/eslint-config/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @task-platform/api...

COPY apps/api apps/api
# Compile with tsc (decorator metadata), then bundle the Lambda entrypoint into one minified
# file (scripts/bundle-lambda.mjs): loading one pre-linked file instead of thousands of
# node_modules files is the main cold-start saving.
RUN pnpm --filter @task-platform/api build \
 && node apps/api/scripts/bundle-lambda.mjs

# Runtime payload: the bundle, the Linux query engine and the Prisma runtime the bundle imports
# (the only external package; it has no dependencies besides Node built-ins).
RUN mkdir -p /lambda/node_modules/@prisma/client/runtime \
 && client="$(readlink -f apps/api/node_modules/@prisma/client)" \
 && cp "$client/package.json" /lambda/node_modules/@prisma/client/ \
 && cp "$client/runtime/library.js" "$client/runtime/library.mjs" /lambda/node_modules/@prisma/client/runtime/ \
 && cp apps/api/dist/bundle/lambda.mjs apps/api/dist/bundle/lambda.mjs.map \
       apps/api/dist/bundle/libquery_engine-linux-arm64-openssl-3.0.x.so.node /lambda/

# ---------------------------------------------------------------------------
# runtime: AWS Lambda Node.js base image (includes the Runtime Interface Client
# and, for local testing, the Runtime Interface Emulator).
# ---------------------------------------------------------------------------
FROM ${LAMBDA_BASE_IMAGE}
# Source maps keep stack traces readable despite minification; measured cost is negligible.
ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps
COPY --from=build /lambda/ ${LAMBDA_TASK_ROOT}/
# Point Prisma at the bundled engine explicitly instead of relying on path discovery.
ENV PRISMA_QUERY_ENGINE_LIBRARY=${LAMBDA_TASK_ROOT}/libquery_engine-linux-arm64-openssl-3.0.x.so.node

# Lambda always runs functions as an unprivileged sandbox user; this makes local
# runs (RIE) non-root too. Files are root-owned and read-only for this user.
USER 1000:1000

# lambda.mjs is an ES module; the runtime resolves "lambda" to it.
CMD ["lambda.handler"]

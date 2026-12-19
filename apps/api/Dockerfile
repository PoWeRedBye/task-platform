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
# a pruned production node_modules for the API with `pnpm deploy`.
# ---------------------------------------------------------------------------
FROM ${NODE_BUILD_IMAGE} AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1
RUN npm install -g corepack@0.37.0 && corepack enable pnpm
WORKDIR /repo

# Manifests first so the dependency layer is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @task-platform/api...

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @task-platform/shared build \
 && pnpm --filter @task-platform/api build

# Self-contained production dependency tree (no dev deps, workspace package copied in).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @task-platform/api deploy --prod --legacy /deploy \
 && rm -rf /deploy/src /deploy/prisma /deploy/test /deploy/Dockerfile \
 && cp -r apps/api/dist /deploy/dist \
 # Only the Linux engine is needed at runtime.
 && find /deploy/dist/generated -name 'libquery_engine-*' ! -name '*linux-arm64*' -delete \
 # @prisma/client ships WASM engines/compilers for every SQL database (~60 MB);
 # the MongoDB client only uses runtime/library.* with the native engine above.
 && find /deploy/node_modules/.pnpm/@prisma+client*/node_modules/@prisma/client \
      \( -path '*/runtime/*wasm*' -o -path '*/runtime/query_engine_bg*' -o -path '*/runtime/query_compiler*' \
         -o -path '*/runtime/edge*' -o -path '*/runtime/react-native*' -o -path '*/generator-build/*' \) \
      -type f -delete

# ---------------------------------------------------------------------------
# runtime: AWS Lambda Node.js base image (includes the Runtime Interface Client
# and, for local testing, the Runtime Interface Emulator).
# ---------------------------------------------------------------------------
FROM ${LAMBDA_BASE_IMAGE}
ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps
COPY --from=build /deploy/package.json ${LAMBDA_TASK_ROOT}/package.json
COPY --from=build /deploy/node_modules ${LAMBDA_TASK_ROOT}/node_modules
COPY --from=build /deploy/dist ${LAMBDA_TASK_ROOT}/dist
# Point Prisma at the bundled engine explicitly instead of relying on path discovery.
ENV PRISMA_QUERY_ENGINE_LIBRARY=${LAMBDA_TASK_ROOT}/dist/generated/prisma/libquery_engine-linux-arm64-openssl-3.0.x.so.node

# Lambda always runs functions as an unprivileged sandbox user; this makes local
# runs (RIE) non-root too. Files are root-owned and read-only for this user.
USER 1000:1000

# package.json has "type": "module", so the handler module is loaded as ESM.
CMD ["dist/lambda.handler"]

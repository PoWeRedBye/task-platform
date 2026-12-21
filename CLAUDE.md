# CLAUDE.md

Task Platform: a small task manager. NestJS API on AWS Lambda (container image, Function URL),
MongoDB Atlas M0 through Prisma, Next.js static frontend on Cloudflare Pages.

## Stack (pinned, see package.json files)

- Node 26 (`.nvmrc`; Lambda base image `public.ecr.aws/lambda/nodejs:26`), pnpm 12 workspaces, GNU Make.
- TypeScript **6.0** — not 7.x: Nest CLI and ts-jest do not support the TS 7 native compiler yet.
- NestJS **12 is ESM-only**: `apps/api` is `"type": "module"`, imports use `.js` suffixes, Jest runs with `--experimental-vm-modules`; in ESM tests import `jest` from `@jest/globals`.
- Prisma **6.19** — not 7.x: Prisma 7 requires a driver adapter and has none for MongoDB (verified: `generate` passes, every query fails). Generator `prisma-client` → `apps/api/src/generated/prisma` (gitignored). Schema sync with `prisma db push`; no Prisma Migrate.
- API contract like rs20: `class-validator` + `@nestjs/swagger` DTO classes in `apps/api/src/dto/{request,response}` → OpenAPI → `openapi-typescript` → `libs/api-types-generator` (generated files are committed) → web uses `openapi-fetch`. After changing DTOs or controllers run `make api-types`; CI fails on stale types. zod is used only for env config (`env-config.ts`).
- Next.js 16 App Router with `output: 'export'`. No server features (no route handlers, server actions, ISR, `next/image` optimisation).

## Layout

```
apps/api        NestJS API. main.ts = local HTTP server, lambda.ts = Lambda handler, create-app.ts = shared setup.
                Layer-first: src/{controllers,services,repository,interfaces,dto/response} with index.ts barrels, one module
                (app.module.ts), env-config.ts, src/common/{errors,filters,logging,middleware,pipes}, src/database (Prisma).
                One folder per layer even for a single file; specs next to the file; tests in test/e2e and test/support.
apps/web        Next.js static UI: components/ (one component per file), hooks/, lib/ (api-client.ts, auth.ts = Cognito PKCE
                sign-in + refresh-token renewal, auth-config.ts, browser.ts = the only code that navigates), test/support (shared test fixtures)
libs/api-types-generator  generated OpenAPI JSON + types (+ TASK_TITLE_MAX_LENGTH read from it). Never edit generated files.
libs/tsconfig            tsconfig presets (base, backend, library, next); apps `extends` them
libs/eslint-config       ESLint base/next-js + Prettier config (import sorting); each package has a thin eslint.config.js
infrastructure/terraform  ECR, Lambda, Function URL, IAM, GitHub OIDC, logs, flood kill switch (kill-switch.tf),
                          optional budget + email alarms
                          (state in S3: bucket task-platform-tfstate-<account>, key task-platform/prod.tfstate)
infrastructure/bootstrap  the S3 state bucket itself (its own state is in the same bucket, key bootstrap.tfstate)
.github/workflows/ci.yml  verify → terraform → docker → deploy (main only)
```

## Commands

Run `nvm use` first. Use `make` (or `gmake` if the system make is broken).

- `make install` · `make dev` (API :3000 + web :3001 against Atlas from `apps/api/.env`) · `make dev-local` (Mongo in Docker)
- `make api-types` — regenerate `libs/api-types-generator` after API DTO/controller changes (`make api-types-check` = CI drift check). Swagger UI: http://localhost:3000/docs (local only).
- `make verify` — format check, lint, knip (`make unused`: unused files/exports/dependencies), typecheck, tests + coverage, build, browser tests (`make e2e-web`), Terraform validate/test. Run before finishing any change.
- `make e2e-web` — Playwright (`apps/web/e2e`): the production static export served with its `_headers` (real CSP) against a fake API and Cognito (`page.route`). Rebuilds `apps/web/out` with test URLs. `make e2e-web-live` checks the deployed site as the e2e user (CI job `live-browser-check` after deploy).
- Single package: `pnpm --filter @task-platform/api test`, `... lint`, `... typecheck`
- `make docker-build` / `make docker-run` / `make lambda-invoke URL_PATH=/tasks` — Lambda image under RIE.
- Git hooks (husky): pre-commit = lint-staged (Prettier + ESLint on staged files), pre-push = format check, lint, typecheck, tests. Do not bypass with `--no-verify`.
- `make github-protect` / `make github-verify` — GitHub ruleset and settings (`infrastructure/github/`); applying changes remote settings: owner approval required.
- `make terraform-validate` — offline (mocked provider) plan tests in `infrastructure/terraform/tests`.

## Architecture rules

- New code goes into the matching layer folder (export it from that folder's `index.ts`) and is registered in `app.module.ts`. Do not add feature modules unless the service grows a second domain.
- Controllers: HTTP only. `TasksService`: business logic. Persistence only via the `TasksRepository` abstract class (also the DI token); `PrismaTasksRepository` is the only Prisma user besides `PrismaService`.
- Auth: global `AuthGuard` (APP_GUARD) requires a Cognito access token on every route; mark public routes with `@Public()`, get the caller with `@CurrentUser()`. Token checks live behind the `AccessTokenVerifier` abstract class (tests use `FakeAccessTokenVerifier`, tokens `test.<userId>`). Failures to get or use Cognito's signing keys (JWKS download or content) are 503 (`IdentityProviderUnavailableError`); every other verifier error is about the token and is 401 (e.g. a token without `iss` raises `ParameterValidationError`).
- Services take domain types (`interfaces/`), never HTTP DTOs.
- Tasks are owner-scoped: every `TasksRepository` method takes `ownerId` and filters by it. Another user's task must behave exactly like a missing one (404), and `ownerId` is never returned.
- `GET /tasks` is keyset-paginated on `(createdAt desc, id desc)`: `limit` 1–100 (default 20), opaque `cursor` (`common/pagination`), next cursor in the `x-next-cursor` header (exposed by CORS in `main.ts` and Terraform; the body stays an array). Never return an unbounded list. A check that a task is absent must follow the cursors to the last page (`listAll` in `e2e-live.mjs`).
- Map DB connectivity failures to `DatabaseUnavailableError` (→ 503). Mongo outages arrive as P2010 "Server selection timeout", not P1001.
- All error bodies follow `ApiErrorResponseDto`; validation errors come from `AppValidationPipe` (`issues[{path,message}]`, one per field); `AllExceptionsFilter` hides 5xx details.
- Logging: `JsonLogger` (one JSON line to stdout). Never log bodies, headers, query strings, or connection strings. Request-scoped values live in `AsyncLocalStorage` (`common/context/request-context.ts`): every line inside a request gets `requestId` (Lambda `awsRequestId`, else a UUID; also the `x-request-id` response header) and `userId`; do not pass them through call chains by hand.
- CORS: in AWS it is set **only** on the Function URL (Terraform). `main.ts` enables it for local dev only. Never add it in `create-app.ts`/`lambda.ts` (duplicate headers break browsers).
- Lambda: the Nest app and Prisma client are created once per execution environment (`getServer()` in lambda.ts); Prisma connects lazily.
- The Lambda image ships an esbuild bundle (`apps/api/scripts/bundle-lambda.mjs` → `lambda.mjs`), not `node_modules`. After adding a runtime dependency, run `make docker-build` and invoke it under RIE: packages that load files by path or optional peers may need an `external` entry. `@IsPhoneNumber` is stubbed out of the bundle.

## Code conventions (API and web)

- Export only what another production module imports (knip fails CI otherwise). Types used in exported signatures stay exported. `configureApp` is the one export kept for tests (the e2e suite builds the same HTTP stack with fakes).
- No code that exists only for tests: no optional constructor/function parameters or component props whose only purpose is injecting fakes, no `resetForTests`-style functions. Tests replace boundaries instead: `jest.mock('@/lib/browser')` / `jest.mock('@/lib/api-client')` in the web app, `jest.spyOn` (stdout, `process.hrtime.bigint`, `crypto.randomUUID`, `CognitoJwtVerifier.create`), the global `fetch`, Nest `overrideProvider`, and fresh module imports (`jest.resetModules()` + `await import()`) for module state.
- Imports are as short as possible: in the API another folder is imported through its `index.js` barrel (`'../services/index.js'`, enforced by `no-restricted-imports`; files of the same folder import each other directly, every layer folder has a barrel); in the web app use `@/…` for `src` and `@test/…` for `test`.
- Types are imported and exported on their own line (`import type { X } from 'm'` next to `import { y } from 'm'`); `import { type X, y }` is a lint error.
- `_name` marks an intentionally unused parameter or binding.

## Web rules

- One React component per file (`react/no-multi-comp`). Props are an `interface <Component>Props` right above the component, not exported unless another module needs it, and taken as `Readonly<…Props>`.
- No props that only pass something down for another component's sake; read build-time config where it is used (`readAuthConfig()`), and keep effects of the browser (navigation) in `lib/browser.ts`.
- Server state goes through TanStack Query (`useQuery`/`useMutation` in `hooks/`); mutations update the cache and invalidate the query. Tests wrap renders with `@test/support/query` (fresh client, no retries). Buttons that send a write are disabled while it runs and guard against repeated clicks with a ref.
- Pass async event handlers directly (`onClick={handleDelete}`); such a handler must catch its own errors.
- A component renders one thing: lists render list items only; loading, error and empty states are their own components (`LoadingPanel`, `ErrorPanel`, `EmptyState`) chosen by the parent.
- CSP has no `'unsafe-inline'`: `scripts/write-headers.mjs` hashes the inline scripts of the export into `script-src`, `style-src` is `'self'`. Never add inline `<style>`/`style="…"` in HTML or third-party scripts; React `style` props are fine (set via the DOM).
- Web lint is type-aware (`strictTypeChecked`, same as the API).

## Testing

- Every source file with behaviour has a test next to it (`*.spec.ts` in the API, `*.test.ts(x)` in the web app), including small components, decorators, request DTOs and route pages. No test file: barrels (`index.ts`), interfaces/types, abstract classes, error classes, Nest modules, `main.ts`.
- Test through the public behaviour of a module (its exported functions, rendered output, HTTP responses), not through internals exported for the test.
- Backend coverage threshold 80% (statements/branches/functions/lines) enforced in `apps/api/jest.config.mjs`. Do not lower it or add exclusions to pass; only generated code and `main.ts` are excluded.
- Unit tests never need MongoDB: mock `TasksRepository` / Prisma delegates; HTTP tests use `test/support/fakes.ts` `InMemoryTasksRepository`.
- Web coverage threshold is also 80 % (`apps/web/jest.config.mjs`).
- No silent passes: no skipped, focused or todo tests (lint errors), no Playwright retries, no `--passWithNoTests`, no `|| true` or `continue-on-error` on a test step. CI logs every test with its result (Jest `verbose` in CI, Playwright `list` reporter, `e2e-live.mjs` prints PASS/FAIL/NOT RUN per check).
- Live e2e after deploy (`apps/api/scripts/e2e-live.sh`, `apps/web/e2e/live`) needs both Cognito test users (`E2E_USERNAME`/`E2E_PASSWORD`, `E2E_OTHER_USERNAME`/`E2E_OTHER_PASSWORD`); missing credentials fail the job, never skip it. Every task of a run is titled `[e2e <E2E_RUN_ID>] …` (CI: `<run id>-<attempt>`), and cleanup deletes only that namespace: never widen it to all `[e2e` tasks. Isolation is checked in both directions.
- User-visible flows that cross the browser (redirects, storage, CSP, headers) get a Playwright test in `apps/web/e2e`; every test there fails on a CSP violation or uncaught error. Browser tests never call real services; the live spec (`e2e/live`) runs only after a deploy.
- ESLint includes `eslint-plugin-sonarjs` recommended ("Sonar way", cognitive complexity ≤ 15): fix findings by simplifying code, do not disable rules.
- No `any`, no disabled tests, no broad `eslint-disable`.

## Infrastructure and safety (require explicit user approval)

- Never run `terraform apply`/`destroy`, `make terraform-apply`, `make deploy`, push images, push git, or create cloud resources without the user's explicit OK.
- `terraform plan`, `validate`, `test`, Docker builds and local containers are fine.
- Secrets: in AWS the connection string is the SSM SecureString `/task-platform/prod/database-url` (Terraform `value_wo` from the ephemeral `TF_VAR_database_url`, required for every plan/apply; written only when `database_url_version` changes; never in state, plan or Lambda env), read by `resolveDatabaseUrl()` at cold start; locally `DATABASE_URL` in `apps/api/.env` wins. Never commit `.env`, `*.tfvars`, `*.tfstate`. Terraform state is remote (S3, locked): there is no local state file; offline checks use `init -backend=false`. Never `terraform state rm/push` or `force-unlock` without the user's OK.
- Cost: no NAT Gateway, API Gateway, ALB, EC2/RDS, provisioned concurrency, KMS CMKs or paid monitoring. Explain cost before adding any AWS resource. Keep arm64, 7-day log retention, ECR lifecycle (3 images), region eu-north-1 (account home Region).
- Flood kill switch (`kill-switch.tf`): more than `kill_switch_invocations_per_5min` invocations in 5 minutes sets the API's reserved concurrency to 0 (alarm → EventBridge → Step Functions, no custom code). Re-enabling (`make api-enable`) is the user's decision, like any change to AWS; `make api-status` is read-only. A `terraform apply` also re-enables it: mention that when a plan shows `reserved_concurrent_executions` changing. Never test the switch against the live API without the user's OK (it takes the API offline).
- Terraform ignores `image_uri` drift on purpose (CI deploys images). Image tags are commit SHAs; ECR tags are immutable.
- Lambda container images must be pushed with `--provenance=false --sbom=false`. The deploy job pushes the image the `docker` job built and smoke-tested (artifact `lambda-image`, same image id), never a rebuild.
- The Cognito user pool has deletion protection on (`cognito_deletion_protection`); turning it off is an infrastructure change that needs the user's OK.

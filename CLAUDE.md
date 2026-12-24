# CLAUDE.md

Task Platform: a small task manager that runs locally. Two NestJS services on PostgreSQL through Prisma
(task API :3000, identity service :3002 with groups and invitations, one database each), shared Nest code
in `libs/nest-common`, cognito-local (Cognito user pool emulator) for sign-up and tokens, Next.js static
frontend. Phase 2 is in progress: identity done; next richer tasks with attachments (MinIO) and assignment
to group members, then gRPC between the services.
There is no cloud deployment; the phase 1 AWS setup is in git history up to `d52e406`.

## Stack (pinned, see package.json files)

- Node 26 (`.nvmrc`), pnpm 12 workspaces, GNU Make, Docker Compose.
- TypeScript **6.0** — not 7.x: Nest CLI and ts-jest do not support the TS 7 native compiler yet.
- NestJS **12 is ESM-only**: `apps/api`, `apps/identity` and `libs/nest-common` are `"type": "module"`, imports use `.js` suffixes, Jest runs with `--experimental-vm-modules`; in ESM tests import `jest` from `@jest/globals`.
- Prisma **7.10** with the `@prisma/adapter-pg` driver adapter (it brings `pg`; do not add `pg` directly). Generator `prisma-client` → `<app>/src/generated/prisma` (gitignored; a new service needs its own `.gitignore` line). Each app's `prisma.config.ts` holds the schema/migrations paths and reads `DATABASE_URL` from that app's `.env`. Schema changes go through **Prisma Migrate** (`make db-migrate NAME=… [APP=identity]`); migrations in `<app>/prisma/migrations` are committed and never edited after they are committed. `migrate deploy` creates a missing database.
- `libs/nest-common` is consumed from its `dist` (built by `make libs`, also part of `make install`, `make dev` and the CI setup action): rebuild it after changing it. Exactly one `@nestjs/common` must be installed: the root devDependency `supports-color` pins the optional peer of `debug` so pnpm does not split Nest into two copies; check `grep -E "^  '@nestjs/common@" pnpm-lock.yaml` after dependency changes.
- PostgreSQL 18 and cognito-local 5.3 in `docker-compose.yml`, images pinned by digest, ports on 127.0.0.1.
- API contract like rs20: `class-validator` + `@nestjs/swagger` DTO classes in `<app>/src/dto/{request,response}` → OpenAPI → `openapi-typescript` → `libs/api-types-generator` (both services; generated files are committed) → web uses `openapi-fetch`. After changing DTOs or controllers run `make api-types`; CI fails on stale types. zod is used only for env config (`nest-common` `config/service-config.ts`).
- Next.js 16 App Router with `output: 'export'`. No server features (no route handlers, server actions, ISR, `next/image` optimisation).

## Layout

```
apps/api        Task API. main.ts = HTTP server, create-app.ts = app setup (nest-common configureApp).
                Layer-first: src/{controllers,services,repository,interfaces,dto/request,dto/response} with index.ts
                barrels, one module (app.module.ts), env-config.ts, src/common/pagination, src/database (Prisma).
                One folder per layer even for a single file; specs next to the file; tests in test/e2e and
                test/support. prisma/ = schema + migrations. scripts/e2e-stack.sh + e2e-stack.mjs = end-to-end run
                of both services against the running stack.
apps/identity   Identity service, same layout: me + groups controllers, GroupsService, InvitationsService,
                UserDirectory (verified email via cognito-local GetUser), GroupsRepository + Prisma implementation,
                src/common/decorators (@CurrentCaller). Database `identity`.
libs/nest-common shared Nest code for both services (built to dist): app setup, config schema, auth guard + verifier
                + JWKS fetcher, decorators, domain errors (NotFound/Forbidden/Conflict → 404/403/409), exception
                filter, logging + request context, validation pipe, withDatabaseErrors, health controller;
                src/testing = test helpers (FakeAccessTokenVerifier, captureLogs), exported as ./testing.
apps/web        Next.js static UI: components/ (one component per file), hooks/, lib/ (api-client.ts = task API client +
                the shared sender, identity-client.ts, auth.ts = user pool API: sign-up, confirm, sign-in, renewal,
                revoke; auth-config.ts), test/support (shared test fixtures)
libs/api-types-generator  generated OpenAPI JSON + types of both services (+ TASK_TITLE_MAX_LENGTH, GROUP_NAME_MAX_LENGTH
                read from them). Never edit generated files.
libs/tsconfig            tsconfig presets (base, backend, library, next); apps `extends` them
libs/eslint-config       ESLint base/next-js + Prettier config (import sorting); each package has a thin eslint.config.js
infrastructure/local     cognito-local seed (user pool local_taskplatform, client taskplatformweb, issuer)
infrastructure/github    repository ruleset and settings scripts
.github/workflows/ci.yml quality gates + browser tests + stack e2e → ci-passed (no deploy)
```

## Commands

Run `nvm use` first. Use `make` (or `gmake` if the system make is broken).

- `make install` · `make up` (Postgres + cognito-local, applies the migrations of both databases) · `make dev` (up + libs, then API :3000, identity :3002, web :3001) · `make down` · `make reset` (deletes local data, asks first) · `make libs` (rebuild nest-common and the API types)
- `make auth-codes` — sign-up confirmation codes from the cognito-local log (it sends no email).
- `make db-migrate NAME=<name> [APP=api|identity]` — create and apply a migration after changing `schema.prisma`.
- `make api-types` — regenerate `libs/api-types-generator` after API DTO/controller changes (`make api-types-check` = CI drift check). Swagger UI: http://localhost:3000/docs and http://localhost:3002/docs.
- `make verify` — format check, lint, knip (`make unused`), typecheck, tests + coverage, build, browser tests (`make e2e-web`). Run before finishing any change.
- `make e2e-web` — Playwright (`apps/web/e2e`): the production static export served with its `_headers` (real CSP) against a fake API, identity service and user pool (`page.route`). Rebuilds `apps/web/out` with test URLs.
- `make e2e-stack` — end-to-end run against both running services + Postgres + cognito-local as two users (needs `make dev`). After any change to auth, persistence or the HTTP stack, run it too: unit tests do not cover the real JWKS download or the real database.
- Single package: `pnpm --filter @task-platform/api test` (or `identity`, `nest-common`, `web`), `... lint`, `... typecheck`
- Git hooks (husky): pre-commit = lint-staged (Prettier + ESLint on staged files), pre-push = format check, lint, typecheck, tests. Do not bypass with `--no-verify`.
- `make github-protect` / `make github-verify` — GitHub ruleset and settings (`infrastructure/github/`); applying changes remote settings: owner approval required.

## Architecture rules

- New code goes into the matching layer folder (export it from that folder's `index.ts` when another folder needs it) and is registered in `app.module.ts`. Do not add feature modules unless the service grows a second domain. Code both services need goes into `libs/nest-common`, not into a copy.
- Identity rules: a user is in at most one group (membership keyed by user id); the creator is the admin and the only role; invitations are by email (stored lower-case, unique per group), claimed with the verified email the user pool returns for the caller's token, never an address from the request. Every group route answers 404 to a non-member; forbidden member actions are 403; conflicts 409. Services throw nest-common's domain errors; the filter maps them.
- Controllers: HTTP only. `TasksService` / `GroupsService` + `InvitationsService`: business logic. Persistence only via the `TasksRepository` / `GroupsRepository` abstract classes (also the DI tokens); their Prisma implementations are the only Prisma users besides `PrismaService`.
- Auth (in nest-common, used by both services): global `AuthGuard` (APP_GUARD) requires an access token of the user pool on every route; mark public routes with `@Public()`, get the caller with `@CurrentUser()`. Token checks live behind the `AccessTokenVerifier` abstract class (tests use `FakeAccessTokenVerifier`, tokens `test.<userId>`). `CognitoAccessTokenVerifier` uses aws-jwt-verify `JwtVerifier` with issuer `COGNITO_ISSUER`, `token_use=access` and `client_id`; the JWKS is downloaded by `JwksFetcher` (global fetch: cognito-local is plain HTTP, the library fetcher is HTTPS-only). Failures to get or use the signing keys are 503 (`IdentityProviderUnavailableError`); every other verifier error is about the token and is 401.
- Services take domain types (`interfaces/`), never HTTP DTOs.
- Tasks (task API) are owner-scoped: every `TasksRepository` method takes `ownerId` and filters by it. Another user's task must behave exactly like a missing one (404), and `ownerId` is never returned. Task ids are UUIDs (v7, generated by Prisma).
- `GET /tasks` is keyset-paginated on `(createdAt desc, id desc)`: `limit` 1–100 (default 20), opaque `cursor` (`common/pagination`), next cursor in the `x-next-cursor` header (exposed by CORS in `main.ts`; the body stays an array). Never return an unbounded list. A check that a task is absent must follow the cursors to the last page (`listAll` in `e2e-stack.mjs`).
- Map DB connectivity failures (Prisma initialization errors and codes P1000, P1001, P1002, P1008, P1017, P2024) to `DatabaseUnavailableError` (→ 503).
- All error bodies follow `ApiErrorResponseDto`; validation errors come from `AppValidationPipe` (`issues[{path,message}]`, one per field); `AllExceptionsFilter` hides 5xx details.
- Logging: `JsonLogger` (one JSON line to stdout). Never log bodies, headers, query strings, or connection strings. Request-scoped values live in `AsyncLocalStorage` (`common/context/request-context.ts`): every line inside a request gets `requestId` (a UUID, also the `x-request-id` response header) and `userId`; do not pass them through call chains by hand. The request line is written when the response closes.
- CORS is set in `main.ts` from `CORS_ORIGINS`.

## Code conventions (API and web)

- Export only what another production module imports (knip fails CI otherwise). Types used in exported signatures stay exported. `configureApp` (nest-common, used by both services' `create-app.ts`) also lets the HTTP suites build the same stack with fakes; `src/testing` of nest-common is the one entry made for tests.
- No code that exists only for tests: no optional constructor/function parameters or component props whose only purpose is injecting fakes, no `resetForTests`-style functions. Tests replace boundaries instead: `jest.mock('@/lib/api-client')` in the web app, `jest.spyOn` (stdout, `process.hrtime.bigint`, `crypto.randomUUID`, `JwtVerifier.create`), the global `fetch` (user pool API in the web, JWKS download in the API), Nest `overrideProvider`, and fresh module imports (`jest.resetModules()` + `await import()`) for module state.
- Imports are as short as possible: in the API another folder is imported through its `index.js` barrel (`'../services/index.js'`, enforced by `no-restricted-imports`; files of the same folder import each other directly, every layer folder has a barrel); in the web app use `@/…` for `src` and `@test/…` for `test`.
- Types are imported and exported on their own line (`import type { X } from 'm'` next to `import { y } from 'm'`); `import { type X, y }` is a lint error.
- `_name` marks an intentionally unused parameter or binding.

## Web rules

- One React component per file (`react/no-multi-comp`). Props are an `interface <Component>Props` right above the component, not exported unless another module needs it, and taken as `Readonly<…Props>`.
- No props that only pass something down for another component's sake; read build-time config where it is used (`readAuthConfig()`).
- Server state goes through TanStack Query (`useQuery`/`useMutation` in `hooks/`); mutations update the cache and invalidate the query. Auth requests (sign-in, sign-up, confirm) run as mutations through `useAuthAction`. Tests wrap renders with `@test/support/query` (fresh client, no retries). Buttons that send a request are disabled while it runs and guard against repeated clicks with a ref.
- Pass async event handlers directly (`onClick={handleDelete}`, `onSubmit={handleSubmit}`); such a handler must catch its own errors.
- A component renders one thing: lists render list items only; loading, error and empty states are their own components (`LoadingPanel`, `ErrorPanel`, `EmptyState`) chosen by the parent.
- User pool errors map to fixed messages (`lib/auth.ts`); never show raw error text. Sign-in errors do not reveal whether an account exists.
- CSP has no `'unsafe-inline'`: `scripts/write-headers.mjs` hashes the inline scripts of the export into `script-src`, `style-src` is `'self'`, `connect-src` allows the API and the user pool endpoint. Never add inline `<style>`/`style="…"` in HTML or third-party scripts; React `style` props are fine (set via the DOM). In Playwright, scope `getByRole('alert')` to a form: Next.js has its own `role="alert"` route announcer.
- Web lint is type-aware (`strictTypeChecked`, same as the API).

## Testing

- Every source file with behaviour has a test next to it (`*.spec.ts` in the API, `*.test.ts(x)` in the web app), including small components, hooks, decorators, request DTOs and route pages. No test file: barrels (`index.ts`), interfaces/types, abstract classes, error classes, Nest modules, `main.ts`.
- Test through the public behaviour of a module (its exported functions, rendered output, HTTP responses), not through internals exported for the test.
- Coverage threshold 80% (statements/branches/functions/lines) in the Jest config of every package (api, identity, nest-common, web). Do not lower it or add exclusions to pass; only generated code and `main.ts` are excluded.
- Unit tests never need a database: mock the repositories / Prisma delegates; HTTP tests use the in-memory repositories in each app's `test/support/fakes.ts` (identity also `FakeUserDirectory`) and `FakeAccessTokenVerifier` from `@task-platform/nest-common/testing`.
- No silent passes: no skipped, focused or todo tests (lint errors), no Playwright retries, no `--passWithNoTests`, no `|| true` or `continue-on-error` on a test step. CI logs every test with its result (Jest `verbose` in CI, Playwright `list` reporter, `e2e-stack.mjs` prints PASS/FAIL/NOT RUN per check).
- Stack e2e (`e2e-stack.sh`) uses two cognito-local users (created on demand); isolation is checked in both directions. Every task and group of a run is named `[e2e <E2E_RUN_ID>] …` (CI: `<run id>-<attempt>`), and cleanup deletes only that namespace: never widen it to all `[e2e` tasks or groups.
- User-visible flows that cross the browser (storage, CSP, headers, auth forms) get a Playwright test in `apps/web/e2e`; every test there fails on a CSP violation or uncaught error. Browser tests never call real services.
- ESLint includes `eslint-plugin-sonarjs` recommended ("Sonar way", cognitive complexity ≤ 15): fix findings by simplifying code, do not disable rules.
- No `any`, no disabled tests, no broad `eslint-disable`.

## Safety (require explicit user approval)

- Never push git, change GitHub settings (`make github-protect`), publish images or create any cloud resource without the user's explicit OK. Docker containers and builds on this machine are fine.
- Secrets: never commit `.env`, `.env.local`, `*.tfvars`. `apps/api/.env` holds only local stack values, but read env files by variable name only.
- `make reset` and `docker compose down -v` delete local users and tasks: run them only for data you created, or with the user's OK.

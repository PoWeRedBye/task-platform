# Task Platform

[![CI](https://github.com/PoWeRedBye/task-platform/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/PoWeRedBye/task-platform/actions/workflows/ci.yml)

**Live:** web https://task-platform.pages.dev · API https://n54sc5q3hu7id33lwn74g4chvq0lffmr.lambda-url.eu-north-1.on.aws/health

A small, production-oriented task manager: users sign up, then list, create and delete their own tasks.

- **API:** NestJS 12 on AWS Lambda (container image, Lambda Function URL), MongoDB Atlas M0 through Prisma.
- **Web:** Next.js 16 static export hosted on Cloudflare Pages.
- **Auth:** Amazon Cognito (email + password sign-up, optional Google), access tokens checked by the API.
- **Ops:** Terraform for AWS (state in S3), GitHub Actions with OIDC (no stored AWS keys), Playwright and live e2e checks after every deploy, structured JSON logs in CloudWatch, email alarms and a flood kill switch.

---

## Contents

- [Architecture](#architecture)
- [Local development](#local-development)
- [Testing](#testing): unit, browser (Playwright), live e2e after deploy
- [Infrastructure](#infrastructure)
- [CI/CD](#cicd)
- [Deployment](#deployment)
- [Cost considerations](#cost-considerations)
- [Flood protection (kill switch)](#flood-protection-kill-switch)
- [Assumptions and limitations](#assumptions-and-limitations)
- [Known technical debt](#known-technical-debt)
- [Scalability](#scalability)
- [Observability](#observability)
- [AI utilization](#ai-utilization)

---

## Architecture

```mermaid
flowchart LR
  user([Browser])
  subgraph CF[Cloudflare Pages]
    web[Static Next.js export]
  end
  subgraph AWS[AWS eu-north-1]
    cognito[Cognito user pool<br/>managed login]
    url[Lambda Function URL<br/>HTTPS + CORS]
    fn[Lambda arm64<br/>NestJS container]
    ssm[(SSM SecureString<br/>database URL)]
    ecr[(ECR<br/>immutable SHA tags)]
    logs[(CloudWatch Logs<br/>7-day retention)]
    alarm[CloudWatch alarms<br/>email + kill switch]
  end
  atlas[(MongoDB Atlas M0)]
  gh[GitHub Actions]

  user -->|HTML/JS| web
  user -->|sign-up / sign-in, PKCE| cognito
  user -->|fetch /tasks, /health + access token| url --> fn
  fn -.->|signing keys| cognito
  fn -->|read at cold start| ssm
  fn -->|Prisma over TLS| atlas
  fn --> logs
  fn --> alarm
  alarm -.->|reserved concurrency 0| fn
  gh -->|OIDC role: push image| ecr
  gh -->|update-function-code, live e2e| fn
  ecr -.->|image pull| fn
```

### Monorepo

pnpm workspaces, no build orchestrator. GNU Make is the single entry point for common commands.

```text
apps/api/                  NestJS API
  src/main.ts              local HTTP server (dev, docker-compose)
  src/lambda.ts            Lambda handler (Function URL events)
  src/app.module.ts        the service module: controllers, services, repository binding
  src/create-app.ts        shared app setup: request context, logging, body limit, validation, error filter
  src/env-config.ts        zod-validated environment config
  src/controllers/         HTTP only: healthcheck, tasks (index.ts barrel)
  src/services/            business rules: TasksService
  src/repository/          TasksRepository (port, DI token) + PrismaTasksRepository
  src/interfaces/          domain types (Task, NewTask, CreateTaskInput, AuthenticatedUser)
  src/dto/request/         request DTOs with validation rules (CreateTaskRequestDto, TaskIdRequestDto)
  src/dto/response/        domain → HTTP contract mapping
  src/common/              cross-cutting: context/, decorators/, errors/, filters/, guards/, logging/,
                           middleware/, pipes/ (every folder has an index.ts barrel)
  src/database/            PrismaModule + PrismaService (lazy connect)
  test/e2e/, test/support/ HTTP tests over an in-memory repository; fakes and env setup
  scripts/                 bundle-lambda.mjs (esbuild bundle for the image), export-openapi.mjs,
                           e2e-live.sh (live API e2e after deploy)
  prisma/schema.prisma     MongoDB schema (prisma db push)
  Dockerfile               multi-stage Lambda image (arm64)
apps/web/                  Next.js App Router, static export
  src/lib/api-client.ts    openapi-fetch client typed by the generated paths, timeouts, error mapping
  src/lib/auth.ts          Cognito sign-in (authorization code + PKCE), session storage, sign-out
  src/lib/auth-config.ts   build-time Cognito settings (NEXT_PUBLIC_COGNITO_*)
  src/lib/browser.ts       the only code that changes the page location (mocked in tests)
  src/lib/query-client.ts  TanStack Query defaults (one retry for network/5xx only, no refetch on focus)
  src/hooks/               useAuth, useTasks (query + create/delete mutations), useHealth (polling query)
  src/components/          one component per file: AppShell, AuthenticatedApp, AccountBar, SignedOutPanel,
                           AuthCallback, TaskBoard, TaskForm, TaskList, TaskItem, HealthIndicator,
                           LoadingPanel, ErrorPanel, EmptyState, QueryProvider
  test/support/            shared test fixtures (@test/support/fixtures) and the query wrapper (@test/support/query)
  e2e/                     Playwright: app.spec.ts (browser tests against a fake API and Cognito),
                           live/ (check of the deployed site), support/ (fake backend, static server, fixtures)
  playwright.config.ts     projects `browser` and `live`, test build settings
  scripts/                 write-headers.mjs (_headers with CSP), write-version.mjs (version.txt),
                           e2e-live-browser.sh (live browser check after deploy)
libs/api-types-generator/  OpenAPI document exported from the API + types generated by openapi-typescript (committed)
libs/tsconfig/             shared compiler presets: base, backend (NestJS), library, next
libs/eslint-config/        shared ESLint (base, next-js) and Prettier (with import sorting) configs
infrastructure/terraform/  ECR, Lambda, Function URL, Cognito, SSM parameter, IAM, GitHub OIDC, logs, budget,
                           alarms, flood kill switch (kill-switch.tf); offline plan tests in tests/
infrastructure/bootstrap/  the S3 bucket for Terraform state
infrastructure/github/     repository ruleset and settings (make github-protect / github-verify)
.github/workflows/ci.yml   quality gates, browser tests, terraform, docker → deploy + live API e2e → live browser check
.github/actions/setup/     shared install step (pnpm, Node, dependencies, Prisma client, API types)
.github/scripts/           coverage-summary.mjs (coverage table in the job summary)
.github/CODEOWNERS         every path owned by the repository owner
```

### Backend

- **Structure:** layer-first, one Nest module per service (`app.module.ts`), with a folder per layer in `src/`: `controllers/`, `services/`, `repository/`, `interfaces/`, `dto/`, each with an `index.ts` barrel, even where a folder holds a single file. Cross-cutting code lives in `src/common/` by kind, also one barrel per folder. Code in another folder is imported through its barrel (`'../services/index.js'`, enforced by ESLint); files of the same folder import each other directly. Specs sit next to the file they test. Request DTOs (`dto/request/`) and response DTOs (`dto/response/`) are classes with `class-validator` and `@nestjs/swagger` decorators.
- **Layers:** controllers only handle HTTP. `TasksService` holds the business rules (list limit, creation, deletion). Services take domain types from `interfaces/`, never HTTP DTOs. Persistence goes through the abstract `TasksRepository` class, which is also the DI token. Only `PrismaTasksRepository` knows about Prisma, so services and controllers are tested without a database.
- **Validation:** a global `AppValidationPipe` (Nest `ValidationPipe` with `whitelist`, `transform`, `stopAtFirstError`) validates the DTO classes. `CreateTaskRequestDto` trims the title, then requires a non-empty string of at most 200 characters; unknown properties are stripped; non-object bodies are rejected. `TaskIdRequestDto` rejects ids that are not MongoDB ObjectIds with 400 before the database is touched. Errors keep the `{ path, message }` issue format, one issue per field.
- **API contract (as in rs20):** the DTO decorators produce an OpenAPI document (`src/swagger.ts`). `make api-types` exports it without a server or database (`apps/api/scripts/export-openapi.mjs`) and runs `openapi-typescript` into `libs/api-types-generator`. The web app calls the API through `openapi-fetch` typed by those generated `paths`, and reads contract limits (such as the 200-character title) from the generated document. CI regenerates the types and fails if the committed files are stale. Swagger UI is served at `http://localhost:3000/docs` by the local server only, not by Lambda.
- **Authentication:** users sign up and sign in with **Amazon Cognito** (email + password with email verification; optional Google). A global `AuthGuard` requires a valid Cognito **access token** (`Authorization: Bearer …`) on every route except `@Public()` ones (`/health`). `CognitoAccessTokenVerifier` checks signature, issuer, expiry, `token_use=access` and client id with `aws-jwt-verify`; the signing keys (JWKS) are fetched once per execution environment and cached. Missing or invalid token (malformed, missing claims, bad signature, expired, wrong client or token use, unknown key id) → 401. Failure to download or use Cognito's signing keys → 503, so an outage is never reported to users as a bad token.
- **Ownership:** each task stores `ownerId` (the Cognito `sub`). Every repository query filters by it, so a user only lists and deletes their own tasks. Deleting another user's task returns the same **404** as a missing one, so task ids of other users cannot be probed. `ownerId` is never returned by the API.
- **Errors:** every non-2xx response has the shape `{ statusCode, error, message, issues? }`. Unexpected errors return a generic 500 and are logged with the stack trace server-side only. 5xx responses never carry details, even when the exception was raised with a contract-shaped body. When the database is unreachable, the API returns **503**.
- **Limits:** JSON bodies are capped at 10 KB (413 above that). `GET /tasks` returns one page, newest first: `limit` 1–100 (default 20); the cursor of the next page comes in the `X-Next-Cursor` response header (absent on the last page) and goes back as `?cursor=`. Keyset pagination on `(createdAt, id)`: pages never skip or repeat a task when tasks are added or deleted in between, and a cursor is opaque and only says where a page starts, so it cannot reach another user's tasks. The web app shows a **Load more** button while older tasks exist.
- **Request logging:** a middleware writes one JSON line per request: `timestamp`, `method`, `path` (without the query string), `statusCode`, `durationMs`, `requestId`, `userId`. It also covers 404s, body-parser errors and requests the client aborted (`message: "request aborted"`). It listens to both `finish` and `close`, because the Lambda adapter emits only `finish`. The lines are info level, so `LOG_LEVEL=warn` turns them off. Bodies, headers and query strings are never logged.

| Endpoint                    | Success                                                                                 | Errors                                               |
| --------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET /health` (public)      | `200 {"status":"ok","uptime":12}`                                                       | none (it does not touch the database)                |
| `GET /tasks?limit=&cursor=` | `200 [{id,title,createdAt}]` (one page of the caller's), `X-Next-Cursor` header if more | 400 (bad `limit`/`cursor`), 401, 503                 |
| `POST /tasks`               | `201 {id,title,createdAt}`                                                              | 401, 400 validation or bad JSON, 413, 503            |
| `DELETE /tasks/:id`         | `204` (no body)                                                                         | 401, 400 malformed id, 404 unknown or not yours, 503 |

`uptime` is the process uptime in seconds. In Lambda, that is the age of the current execution environment, not of the deployment.

### Frontend

A static export with no Node server, so no SSR, route handlers or server actions. Sign-in uses the Cognito **managed login** pages with the OAuth 2.0 authorization code flow and **PKCE** (`src/lib/auth.ts`): "Sign in" / "Create account" (/ "Continue with Google") redirect to Cognito, which returns to `/auth/callback/`, where the code is exchanged for tokens (state checked against CSRF).

Tokens and refresh (`src/lib/auth.ts`, `src/hooks/use-auth.ts`):

- The **access token** (60 minutes) lives only in memory. The ID token is read once for the user's id and email and then dropped.
- The **refresh token** (30 days) is kept in `sessionStorage`: a reload of the tab restores the session without a redirect, a new tab or a closed browser needs a new sign-in (one click while the Cognito session cookie lives). Tabs are independent.
- The session is renewed at the `/oauth2/token` endpoint a minute before the access token expires, and when the API answers 401: the request is retried once with the new token, and parallel requests share one renewal.
- The app client **rotates refresh tokens**: every renewal returns a new refresh token and the old one stops working (10-second grace period for retries). A stolen refresh token stops working at the next legitimate renewal, and a reused one is refused.
- "Sign out" revokes the refresh token at `/oauth2/revoke` (which also invalidates the access tokens issued from it) and ends the Cognito session.
- See [Known technical debt](#known-technical-debt) for why tokens are still readable by scripts on the page.

Safety details of the sign-in flow:

- The callback checks the state before anything else. A redirect this tab did not start is rejected with a fixed message, so text from a crafted link (`error_description`) is never shown. Cognito errors map to fixed messages.
- A refresh token Cognito no longer accepts (expired, revoked, reused) signs the user out with "Your session has expired". If Cognito cannot be reached, the refresh token is kept, so a reload can still restore the session.
- A renewal that finishes after "Sign out" stores nothing.
- The task board is keyed by the user id, so a renewal keeps it as it is, and a different user signing in never sees the previous user's tasks.
- Token endpoint failures (network, non-OK, non-JSON) show a safe message, never a parser error.

`AppShell` shows the health badge and either the sign-in panel or `AuthenticatedApp` (account bar and `TaskBoard`). Server data goes through TanStack Query (`QueryProvider` in `app/page.tsx`, `lib/query-client.ts`: one retry only for network errors and 5xx, no refetch on focus). `TaskBoard` uses `useTasks` (query `['tasks', userId]`; a create or delete updates the cache at once and then invalidates the query, so the list is fetched again and also shows changes made in another tab) and picks `LoadingPanel`, `ErrorPanel` (with retry), `EmptyState` or `TaskList`; `TaskList` only renders the items. `useHealth` polls `/health` every 30 s while the tab is visible. The add and delete buttons are disabled while their request (and the refetch after it) runs, and a ref guard drops clicks that arrive before that re-render, so a pressed-many-times button sends one request. The layout is responsive down to 320 px.

Conventions: one component per file, props as `interface <Component>Props` taken as `Readonly<…>`, async handlers passed directly (`onClick={handleDelete}`) and catching their own errors, no props or parameters that exist only for tests. `NEXT_PUBLIC_API_URL` is inlined at build time, and a production build fails if it is missing.

### Database access

Prisma 6.19 with the `prisma-client` generator (ESM output in `apps/api/src/generated`, gitignored). MongoDB requires a replica set for Prisma writes: Atlas is one, and locally docker-compose starts a single-node replica set. The schema is synced with `prisma db push`, which creates the `createdAt` index. Prisma Migrate is not used.

### Lambda model

`lambda.ts` builds the Nest app once per execution environment, during the Lambda **init phase** (top-level `await prewarm()`), and reuses it, and with it the Prisma client and its connection pool, on warm invocations. A failed bootstrap (for example invalid config) is retried on the next invocation instead of poisoning the environment. Prisma connects lazily: a database outage turns into 503 responses rather than a failed cold start. `@codegenie/serverless-express` translates Function URL events (payload v2.0) to Express. `main.ts` is used only locally.

#### Cold start

The image does not ship `node_modules`. `apps/api/scripts/bundle-lambda.mjs` bundles the compiled entrypoint (`dist/lambda.js`, tsc output with decorator metadata) into one minified ESM file with esbuild; only the Prisma runtime and its native engine stay as files. The config uses `zod/mini`, and the bundle replaces `libphonenumber-js` (pulled in by class-validator for `@IsPhoneNumber`, unused) with a stub that throws if used.

| Measured (Docker, Lambda base image, first `/health` on a fresh container) | Before      | After       |
| -------------------------------------------------------------------------- | ----------- | ----------- |
| Module loading at 0.3 vCPU (≈ 512 MB)                                      | ~1.5 s      | ~0.5 s      |
| Cold request at 0.3 vCPU (≈ 512 MB)                                        | 1.2–2.7 s   | 0.83–1.0 s  |
| Cold request at 0.58 vCPU (≈ 1024 MB)                                      | 0.60–0.66 s | 0.29–0.32 s |

In AWS the function now runs with 1024 MB (more CPU); real numbers are in the `REPORT` lines (`Init Duration`). After a deployment the first start is slower while Lambda caches the new image. A V8 compile cache (`NODE_COMPILE_CACHE`) was tried and gave no measurable gain, so it is not used.

---

## Local development

### Prerequisites

- Node.js 26 (`nvm install && nvm use`).
- pnpm 12.30.1 (`npm i -g pnpm@12.30.1`), the version in `packageManager` (`package.json`). CI (`pnpm/action-setup`), Cloudflare Pages and the Dockerfile read that field, so update it and reinstall when bumping pnpm.
- Docker (Desktop) for MongoDB and the Lambda image.
- GNU Make. On macOS, if `/usr/bin/make` fails with an Xcode error, use `gmake` (`brew install make`) or repair the developer tools with `sudo xcode-select --switch /Library/Developer/CommandLineTools`.
- Terraform ≥ 1.9 (only for infrastructure work), AWS CLI v2, `jq`.

### Install and run

This is a single-environment test project: local development and the Lambda use the **same Atlas database** through the same least-privilege user. A real product would add a separate dev database and user.

| Used by                     | Database        | Atlas user      | Privileges                          |
| --------------------------- | --------------- | --------------- | ----------------------------------- |
| Lambda and local `make dev` | `task-platform` | `app`           | `readWrite` on `task-platform` only |
| you, in the Atlas UI        | all             | your admin user | `atlasAdmin`, never used by the app |

```bash
make install   # deps, API types build, Prisma client, creates apps/api/.env and apps/web/.env.local
# put the `app` user's connection string into DATABASE_URL in apps/api/.env
make db-push   # create the collection and indexes (idempotent)
make dev       # API on http://localhost:3000, web on http://localhost:3001
```

Offline alternative with MongoDB 8 in Docker (single-node replica set on 127.0.0.1:27017): `make db-push-local` then `make dev-local`. Both override `DATABASE_URL` from `.env`.

### Environment variables

API (`apps/api/.env`, see `.env.example`):

| Variable                 | Default                 | Purpose                                                                                                                              |
| ------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`           | — (required locally)    | MongoDB connection string. Keep `serverSelectionTimeoutMS` below the Lambda timeout (5000 recommended)                               |
| `DATABASE_URL_PARAMETER` | —                       | Name of the SSM SecureString to read `DATABASE_URL` from at cold start (set by Terraform in AWS). Ignored when `DATABASE_URL` is set |
| `PORT`                   | `3000`                  | Local server only                                                                                                                    |
| `CORS_ORIGINS`           | `http://localhost:3001` | Local server only; in AWS, CORS is configured on the Function URL                                                                    |
| `LOG_LEVEL`              | `info`                  | `debug`, `info`, `warn`, `error`                                                                                                     |
| `PRISMA_LOG_QUERIES`     | `false`                 | Log query durations at debug level                                                                                                   |
| `COGNITO_USER_POOL_ID`   | — (required)            | `terraform output cognito_user_pool_id`                                                                                              |
| `COGNITO_CLIENT_ID`      | — (required)            | `terraform output cognito_client_id`; access tokens of other clients are rejected                                                    |

Web (`apps/web/.env.local`): `NEXT_PUBLIC_API_URL` (API base URL without a trailing slash), `NEXT_PUBLIC_COGNITO_DOMAIN` (`terraform output cognito_domain_url`), `NEXT_PUBLIC_COGNITO_CLIENT_ID`, and optionally `NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED=true`. The Cognito client accepts `http://localhost:3001/auth/callback/` for local dev, so local sign-in works against the real user pool.

Invalid or missing API configuration fails at startup with variable names only (values are never echoed).

---

## Testing

| Level                           | Where                                   | Runs against                                                     | Command                            | In CI                                                   |
| ------------------------------- | --------------------------------------- | ---------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------- |
| Unit and component tests        | `*.spec.ts` (API), `*.test.ts(x)` (web) | mocks and fakes, no database                                     | `make test` / `make test-coverage` | `test` job, every run                                   |
| API HTTP tests                  | `apps/api/test/e2e`                     | the full Nest HTTP stack with an in-memory repository            | part of `make test`                | `test` job, every run                                   |
| Browser tests (Playwright)      | `apps/web/e2e`                          | the production web build with its real CSP, fake API and Cognito | `make e2e-web`                     | `browser` job, every run                                |
| Live API e2e                    | `apps/api/scripts/e2e-live.sh`          | the deployed Lambda, two real Cognito users                      | `make e2e-live`                    | `deploy` job, after every deploy (a failure rolls back) |
| Live browser check (Playwright) | `apps/web/e2e/live`                     | the deployed site on Cloudflare Pages and the deployed API       | `make e2e-web-live`                | `live-browser-check` job, after deploy                  |

```bash
make test            # all unit tests
make test-coverage   # with coverage; API and web fail below 80 %
make lint            # ESLint (typescript-eslint strict type-checked for API and web, next/core-web-vitals, Sonar way)
make unused          # knip: unused files, exports, types and dependencies
make typecheck       # tsc --noEmit everywhere
make build           # production builds
make e2e-web         # browser tests (Playwright, Chromium)
make verify          # all of the above + Prettier check + Terraform validate/test
```

### Unit and HTTP tests

Every source file with behaviour has a test next to it (`*.spec.ts` in the API, `*.test.ts(x)` in the web app), including small components, decorators, request DTOs and route pages. Barrels, interfaces, abstract classes, error classes, Nest modules and `main.ts` have none. Tests go through the public behaviour of a module; production code has no hooks for tests. Tests replace boundaries instead: `jest.mock('@/lib/browser')` and `jest.mock('@/lib/api-client')` in the web app, `jest.spyOn` (stdout, clock, `crypto.randomUUID`, the aws-jwt-verify factory), the global `fetch`, Nest `overrideProvider`, and fresh module imports for module state (the Lambda handler's cached app). Web components and hooks that use TanStack Query render inside `@test/support/query` (a fresh query client per test, no retries).

No test needs a database. Unit tests mock `TasksRepository` or the Prisma delegates. `apps/api/test/e2e/app.e2e.spec.ts` runs the full HTTP stack (routing, body parsing, validation, error filter, logging) with an in-memory repository. `src/lambda.spec.ts` drives the real Lambda handler with Function URL events.

### Browser tests (Playwright)

`make e2e-web` builds the production static export with test settings (`E2E_BUILD_ENV` in `apps/web/playwright.config.ts`), serves it the way Cloudflare Pages does (`e2e/support/static-server.ts` applies `out/_headers`, so the real CSP is enforced) and drives Chromium against a fake API and Cognito (`e2e/support/fake-backend.ts`, `page.route`). No real service is called. Every test also fails on a CSP violation or an uncaught page error (`e2e/support/test.ts`).

| Test (`e2e/app.spec.ts`)                                       | Checks                                                                                                                             |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| signed out: welcome page, API status and security headers      | the signed-out page, the health badge, CSP and the other headers from `_headers`                                                   |
| sign-in with PKCE keeps only the refresh token                 | the authorization-code + PKCE redirect, only the refresh token in `sessionStorage`                                                 |
| create account opens the Cognito sign-up page                  | the sign-up redirect with PKCE                                                                                                     |
| tasks: validate, create, survive a reload, delete              | client-side validation, create, the session restored and the refresh token rotated on reload, delete                               |
| a rejected access token is renewed and the request retried     | a 401 renews the token once and repeats the request                                                                                |
| a refresh token Cognito refuses ends the session with a notice | an expired session returns to the welcome page with a notice                                                                       |
| sign out revokes the refresh token                             | revocation, then the welcome page                                                                                                  |
| a callback this tab did not start shows only a fixed message   | a forged `/auth/callback` is refused                                                                                               |
| unknown paths get the 404 page with status 404                 | the static 404 page                                                                                                                |
| a slow create or delete is sent once                           | five clicks on a slow API send one `POST` and one `DELETE`                                                                         |
| after a create the list is fetched again                       | the query invalidation shows a task added elsewhere                                                                                |
| older tasks load page by page                                  | 20 tasks first, **Load more** follows the `x-next-cursor` header (CORS-exposed) to the rest, the count appears once all are loaded |

`make e2e-web` rebuilds `apps/web/out` with the test URLs; run `make build` again before serving a local build. `make install` downloads Chromium. In CI the `browser` job lists every test with its result, has no retries, and uploads the Playwright report when a test fails (see [No silent passes](#no-silent-passes)).

### Live checks after deploy

Both run only against the deployed app, as two dedicated Cognito test users, and delete everything they create.

- **Live API e2e** (`apps/api/scripts/e2e-live.sh`, `make e2e-live`), 11 checks: public `/health`, 401 without or with a forged token, create (trimmed title, no `ownerId`), list order, paging with a cursor (and 400 for `limit=0`), **isolation in both directions** (the second user neither lists nor deletes the first user's task, which survives the attempt; the first user neither lists nor deletes a task of the second user; a foreign delete is the same 404 as a missing task), 400s, delete and 404 on a second delete. Every "is (not) listed" check and the cleanup follow the page cursors to the last page, so a task on a later page cannot pass a check by accident. Part of the `deploy` job: a failure rolls the deploy back. Details in [Observability](#observability).
- **Live browser check** (`apps/web/e2e/live/site.spec.ts`, `make e2e-web-live`, `apps/web/scripts/e2e-live-browser.sh`): waits until Cloudflare Pages serves the commit (`/version.txt`), signs the e2e user in with the Cognito admin API, hands the refresh token to the page, creates, reloads and deletes a task, signs out, and fails on any CSP problem. A separate CI job, so a web problem never rolls back the API.

**Required credentials.** Both users are required: `E2E_USERNAME` / `E2E_PASSWORD` and `E2E_OTHER_USERNAME` / `E2E_OTHER_PASSWORD` (GitHub `production` environment secrets; locally in `apps/api/.env`). Nothing is skipped silently: when one is missing, the `deploy` job fails in its first step, before an image is built or deployed, the `live-browser-check` job fails in its first step, and the scripts exit with an error.

**Test data namespace.** Every task of a run is titled `[e2e <run id>] …`. In CI the run id is `<GitHub run id>-<attempt>` (`E2E_RUN_ID`), so a re-run attempt has its own namespace; a local run makes up `local-<time>-<random>`. The run id may only contain letters, digits, `.`, `-` and `_`, and the namespace ends with `]`, so one namespace is never the prefix of another (`123-1` never matches `123-10`). The checks delete their own tasks, and an `always()` cleanup step of each job (`e2e-live.sh --cleanup` with the same `E2E_RUN_ID`, for both users) deletes **only this run's namespace**: real tasks, a run going on at the same time and other attempts are never touched. A cleanup failure is a warning, not a failed job, so it never rolls back an image that passed its checks; leftovers of a run are removed with `make e2e-live-cleanup E2E_RUN_ID=<run id>-<attempt>` (the run id is printed as `run [e2e …]` in the job log).

### No silent passes

A run is green only when every test ran and passed, and the CI log shows each test with its result:

| Where                                        | A test that does not run or fails                                                                                                                                                                                                                                          | What the log shows                                                                                                                                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jest (`test` job)                            | fails the job; `.skip`, `x…`, `.only` and `.todo` are lint errors; no `--passWithNoTests`, so an empty run fails                                                                                                                                                           | in CI (`verbose`) every test with ✓/✕ per file; each failed test is an error annotation (`github-actions` reporter)                                                                                                         |
| Playwright (`browser`, `live-browser-check`) | fails the job; **no retries**, so a test that failed once is never reported green as "flaky"; `test.only` fails in CI (`forbidOnly`), `.skip`, `.fixme` and `test.describe.skip/fixme/only` are lint errors; a spec without its settings throws and "No tests found" fails | every test with ✓/✘ (`list` reporter), failures as error annotations (`github` reporter), the HTML report as an artifact on failure                                                                                         |
| Live API e2e (`deploy`)                      | fails the job (and rolls back); a check after a failed one is reported as `NOT RUN`, and the run passes only if all checks ran and passed and the cleanup succeeded                                                                                                        | one line per check: `PASS`, `FAIL` with the reason, or `NOT RUN`, then `e2e passed/FAILED: N passed, N failed, N not run, of N checks`; each failure is an error annotation, and the results are a table in the job summary |
| Live browser check                           | fails the job when Cloudflare Pages does not serve the deployed commit within 10 minutes, instead of testing an older build                                                                                                                                                | as Playwright above                                                                                                                                                                                                         |
| Credentials                                  | missing `E2E_*` secrets fail `deploy` and `live-browser-check` in their first step                                                                                                                                                                                         | an error annotation naming the missing secret                                                                                                                                                                               |

The only steps allowed to fail without failing the job are not tests: the full (dev) `pnpm audit` report, `docker logs` after a failed smoke test, and the separate cleanup steps (a warning; a failed cleanup inside the check itself does fail it).

### Coverage

At the time of writing (`make test-coverage`, the gate is 80 % in both Jest configs):

| Package | Tests | Statements | Branches | Functions | Lines |
| ------- | ----- | ---------- | -------- | --------- | ----- |
| api     | 199   | 99.7 %     | 92.1 %   | 99.0 %    | 100 % |
| web     | 163   | 100 %      | 95.3 %   | 100 %     | 100 % |

Plus 12 browser tests and 1 live browser check. Excluded from API coverage: generated Prisma code and `src/main.ts` (process entrypoint, exercised by the Docker/RIE smoke test).

### Lambda image locally

```bash
make docker-run                        # builds the arm64 image, starts Mongo + emulator on :9000
make lambda-invoke URL_PATH=/health
make lambda-invoke URL_PATH=/tasks
make docker-stop
```

---

## Infrastructure

All AWS resources are in `infrastructure/terraform` (region `eu-north-1`, the home Region of the AWS account; see [Assumptions](#assumptions-and-limitations)):

| Resource                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ECR repository                                   | Immutable tags, scan on push (basic), AES256, lifecycle: keep 3 images (current + rollback), expire untagged after 1 day. Repository policy lets only this function pull. `force_delete` so `terraform destroy` removes it with its images                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Lambda function                                  | Image, **arm64**, 1024 MB, 10 s timeout. No reserved concurrency by default (new accounts have a quota of 10, see below); set `lambda_reserved_concurrency` after a quota increase. The kill switch sets it to 0 during a flood (see [Flood protection](#flood-protection-kill-switch)). `image_uri` changes are ignored because CI owns deployments                                                                                                                                                                                                                                                                                                              |
| Lambda Function URL                              | `NONE` auth (public browser API; task routes check a Cognito access token in the app), CORS limited to `cors_allowed_origins`, methods GET/POST/DELETE, headers `authorization` and `content-type`, `x-request-id` and `x-next-cursor` exposed. Both public invoke permissions are declared explicitly                                                                                                                                                                                                                                                                                                                                                            |
| CloudWatch log group                             | `/aws/lambda/<name>`, 7-day retention, created before the function so Lambda never creates an unmanaged, never-expiring group                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cognito user pool + app client                   | Essentials tier, email as username, verified by Cognito's own email (free sender), passwords ≥ 12 characters; **deletion protection on** (`cognito_deletion_protection`, default `true`: the pool holds every account; set it to `false` and apply before a deliberate `terraform destroy`). Managed login domain with branding; optional Google identity provider. Public app client (authorization code + PKCE, callback `<origin>/auth/callback/` for the Pages URL and `http://localhost:3001`), access/ID tokens 60 min, refresh token 30 days with rotation and revocation; `ALLOW_ADMIN_USER_PASSWORD_AUTH` only for the e2e users (needs IAM credentials) |
| SSM parameter `/task-platform/prod/database-url` | MongoDB connection string as a **SecureString** (standard tier, AWS managed key `aws/ssm`: free). Terraform writes it through the write-only `value_wo` from an **ephemeral** variable, so it is in neither the plan file nor the state, and the function gets only the parameter name (`DATABASE_URL_PARAMETER`). Every plan and apply needs `TF_VAR_database_url`; SSM is written only when `database_url_version` changes (+1 after a password change)                                                                                                                                                                                                         |
| Lambda execution role                            | May only write to its own log group and read the SSM database parameter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| GitHub OIDC provider + deploy role               | Trust is limited to one exact `sub`: `<prefix>:environment:production`, where the prefix is GitHub's immutable `repo:<owner>@<owner_id>/<repo>@<repo_id>` (variable `github_oidc_subject_prefix`; legacy `repo:<owner>/<name>` when unset). The role may only push to and delete images from this repository (deleting is used for a rolled-back image), update and read this function, and call `cognito-idp:AdminInitiateAuth` on this user pool (the e2e users sign in for the live checks)                                                                                                                                                                    |
| AWS Budget (optional)                            | Alerts at $1, $5, $10 actual and $5 forecasted, counted before credits (on the free plan net cost stays $0 until the credits run out), when `budget_alert_email` is set                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| CloudWatch alarms (optional)                     | Email through SNS on more than `alarm_invocations_per_hour` (1000; real use is under 100 per hour, so it also emails when many people use the site at once) invocations in an hour (request flood), on any function error (crash, timeout, out of memory), on any throttled request (concurrency quota reached, or the kill switch fired) and on p95 duration above `alarm_p95_duration_ms` (2000 ms; warm requests take well under 500 ms) for 15 minutes in a row (slow database). Same email; the subscription is confirmed once from the AWS message                                                                                                          |
| Flood kill switch                                | More than `kill_switch_invocations_per_5min` (3000; the busiest 5 minutes so far had 43) API invocations in 5 minutes: an EventBridge rule on the alarm starts a Step Functions state machine that sets the function's reserved concurrency to **0**. The API then answers 429 without running until `make api-enable`; `make api-status` shows the state. Emails the alert address when set. No custom code; least-privilege roles (the state machine may only call `PutFunctionConcurrency` on this function)                                                                                                                                                   |
| S3 state bucket (`infrastructure/bootstrap`)     | Terraform state of both configs: versioned, SSE-S3, private, TLS only, S3-native locking, `prevent_destroy`. Created once, separately from the stack it serves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**State** lives in S3, not on a laptop: bucket `task-platform-tfstate-<account id>`, key `task-platform/prod.tfstate`. The bucket comes from a separate small config, `infrastructure/bootstrap` (its own state is in the same bucket, key `bootstrap.tfstate`):

- versioning: every apply keeps the previous state; noncurrent versions expire after 90 days, the 10 newest are always kept;
- SSE-S3 encryption (free, no KMS key), all public access blocked, ACLs disabled, a bucket policy that denies requests without TLS, `prevent_destroy`;
- locking with S3's own lock file (`use_lockfile`, Terraform ≥ 1.10), so no DynamoDB table.

The state holds no database secret (see the SSM row above); access to the bucket is still limited to the AWS account's administrators. `make terraform-validate` and CI run `init -backend=false` and never read it. To roll back a bad apply, restore the previous object version of `task-platform/prod.tfstate` in the S3 console.

### Configure, validate, plan

```bash
cp infrastructure/terraform/terraform.tfvars.example infrastructure/terraform/terraform.tfvars   # edit values
# Needed for every plan AND apply (ephemeral: never stored in the plan or state). SSM is written
# only when database_url_version in terraform.tfvars changes (e.g. after a password change):
export TF_VAR_database_url='mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority&serverSelectionTimeoutMS=5000'
make aws-login            # AWS_PROFILE defaults to task-platform
make terraform-init
make terraform-validate   # fmt, validate, offline plan tests (mocked provider, no credentials)
make terraform-plan       # real plan, saved to plan.tfplan, read-only
```

`make cost-check` shows the account's Lambda concurrency quota. New accounts have **10**, and AWS requires 10 unreserved executions, so a reservation fails there: that is why `lambda_reserved_concurrency` defaults to `null`, and the account quota itself caps concurrency at 10. After a quota increase, set it to e.g. 5.

### Required AWS permissions (for the human running Terraform)

Create/update/read on: ECR (repository, lifecycle and repository policy), Lambda (function, function URL, permissions, concurrency), Cognito (user pool, domain, app client, identity provider, managed login branding), IAM (roles, inline policies, `iam:PassRole` for the execution, kill switch and EventBridge roles, OIDC provider), Step Functions and EventBridge (kill switch), SSM (the database parameter), CloudWatch Logs (log group, retention), Budgets, CloudWatch alarms and SNS (optional), S3 (the state bucket and its objects), and `sts:GetCallerIdentity`. An administrator-equivalent SSO permission set for this account works. A scoped policy should cover exactly those services.

### First deployment (bootstrap order)

The state bucket comes first, created with local state that is then moved into the bucket itself. The function cannot be created before its image exists, so the stack itself is applied in two steps:

```bash
# 0. State bucket: comment out its backend block, apply, restore the block, then
#    terraform -chdir=infrastructure/bootstrap init -migrate-state
terraform -chdir=infrastructure/bootstrap init && terraform -chdir=infrastructure/bootstrap apply
# 1. ECR only
terraform -chdir=infrastructure/terraform apply -target=aws_ecr_repository.api -target=aws_ecr_lifecycle_policy.api
# 2. Push the first image tagged with the current commit
REPO=$(terraform -chdir=infrastructure/terraform output -raw ecr_repository_url)
aws ecr get-login-password | docker login --username AWS --password-stdin "${REPO%%/*}"
docker buildx build --platform linux/arm64 --provenance=false --sbom=false -f apps/api/Dockerfile -t "$REPO:$(git rev-parse HEAD)" --push .
# 3. Everything else, with image_tag = that commit SHA in terraform.tfvars
make terraform-plan && make terraform-apply
```

Then: on Atlas, create the `app` user with `readWrite` on `task-platform` only (see [Local development](#install-and-run) for the user layout), and run `DATABASE_URL=<prod url> make db-push` once against the production database.

---

## CI/CD

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and manually.

| Job                  | Runs on                                                           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`             | every run                                                         | Prettier check (`pnpm run format:check`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `lint`               | every run                                                         | ESLint, type-aware, shared config from `libs/eslint-config`, including SonarSource's "Sonar way" rules (`eslint-plugin-sonarjs`: cognitive complexity ≤ 15, bugs, code smells, security hotspots). Findings appear as inline annotations on the PR diff                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `unused`             | every run                                                         | knip: unused files, exports, types and dependencies (`pnpm run unused`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `typecheck`          | every run                                                         | `tsc --noEmit` in every package                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `test`               | every run                                                         | Jest with coverage; API **and** web fail below 80 % on any metric; the log lists every test with ✓/✕ and each failure is an annotation; a coverage table is written to the job summary (`.github/scripts/coverage-summary.mjs`); uploads the API coverage report. See [Unit and HTTP tests](#unit-and-http-tests)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `build`              | every run                                                         | Production builds: API (`nest build`), API types lib, static web export                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `browser`            | every run                                                         | **Playwright e2e** (`make e2e-web`, 12 tests): the production web build with its real CSP in Chromium against a fake API and Cognito; no retries, every test with ✓/✘ in the log, failures as annotations; part of `ci-passed`, so a failure blocks the PR and the deploy; uploads the report on failure. See [Browser tests](#browser-tests-playwright)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `api-types`          | every run                                                         | Regenerates OpenAPI + client types and fails if the committed files are stale                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `audit`              | every run                                                         | `pnpm audit --prod --audit-level high` blocks; the full (dev) audit is reported only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `workflow-lint`      | every run                                                         | actionlint (with shellcheck) on the workflow files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `terraform`          | every run                                                         | `fmt -check`, `init -backend=false`, `validate`, `terraform test` (offline plan tests with a mocked provider: Lambda, Function URL, Cognito, alarms, kill switch, IAM); `fmt` and `validate` for `infrastructure/bootstrap`. Never reads the remote state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `docker`             | every run                                                         | Builds the arm64 Lambda image natively and smoke-tests `/health` through the RIE; on `main` it saves that image (with its id) as a 1-day artifact for `deploy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ci-passed`          | every run, after all jobs above                                   | Green only if every gate above succeeded (`format`, `lint`, `unused`, `typecheck`, `test`, `build`, `browser`, `api-types`, `audit`, `workflow-lint`, `terraform`, `docker`). The one required status check of the `main` ruleset                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `deploy`             | push to `main` when `DEPLOY_ENABLED` is `true`, after `ci-passed` | Fails at once if a deployment variable or one of the four `E2E_*` secrets is missing → OIDC → ECR login → load the image the `docker` job smoke-tested (fails if its id differs) and push it as `:<commit-sha>`, checking ECR holds a single-image manifest → `update-function-code` → wait → `/health` check with retries → **live API e2e** (`apps/api/scripts/e2e-live.sh` as both Cognito test users, isolation in both directions; every check `PASS`/`FAIL`/`NOT RUN` in the log and a results table in the job summary; see [Live checks after deploy](#live-checks-after-deploy)) → `always()` removal of this run's `[e2e <run id>-<attempt>]` tasks only → **automatic rollback** to the previous image if the check or the e2e run fails, or the job is cancelled or times out; the failed image is then deleted from ECR |
| `live-browser-check` | after a successful `deploy`                                       | Fails at once if one of the four `E2E_*` secrets is missing, then waits until Cloudflare Pages serves this commit (`/version.txt`, up to 10 min; fails if it does not), runs the **Playwright live e2e** (`make e2e-web-live`) against the deployed site as the e2e user, then an `always()` removal of this run's `[e2e <run id>-<attempt>]` tasks only. See [Live checks after deploy](#live-checks-after-deploy). A separate job, so a web problem never rolls back the API                                                                                                                                                                                                                                                                                                                                                       |

Each quality gate is a separate job, so a pull request shows one status check per gate. Installation is shared through the composite action `.github/actions/setup`. Runs of the same ref share a concurrency group: a new push cancels an older pull-request run, but never a running deploy.

Security properties:

- No AWS keys in GitHub. The deploy job gets a short-lived OIDC token (`id-token: write` only in that job).
- New GitHub repositories issue OIDC tokens with an **immutable subject** (`repo:PoWeRedBye@23582114/task-platform@1504462082:...`). A trust policy written for `repo:<owner>/<name>` then fails with `Not authorized to perform sts:AssumeRoleWithWebIdentity`. Read the prefix with `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix` and set `github_oidc_subject_prefix` in `terraform.tfvars`.
- The IAM trust policy accepts only `repo:<owner>/<name>:environment:production`, so other branches, pull requests and forks cannot assume the role. Workflows use `pull_request`, never `pull_request_target`.
- Actions are pinned to commit SHAs; default `GITHUB_TOKEN` permissions are empty; checkout does not persist credentials.
- Images are tagged with the immutable commit SHA; ECR rejects tag overwrites.

### Code quality rules (Sonar way without SonarQube)

`libs/eslint-config` enables `eslint-plugin-sonarjs` (maintained by SonarSource) with its `recommended` config, which mirrors the "Sonar way" profile: about 230 rules, including `cognitive-complexity` (max 15 per function). They run everywhere ESLint runs: the editor, the pre-commit hook and the `lint` CI job. No SonarQube server or token is involved. SonarQube Cloud is free for public repositories and could be added later for dashboards and history; that would mean connecting the repository to an external service.

Coverage: both apps enforce 80 % statements, branches, functions and lines in their Jest config, so the same gate applies locally and in CI.

House rules on top of that (`libs/eslint-config/src/conventions.js`, partly taken from rs20):

- types are imported and exported on their own line (`import type { X } from 'm'`); `import { type X, y }` is an error;
- `_name` marks an intentionally unused parameter;
- one React component per file (`react/no-multi-comp`);
- async handlers are allowed in JSX attributes (`no-misused-promises` with `checksVoidReturn.attributes: false`);
- in the API, other folders are imported through their `index.js` barrel (`no-restricted-imports`).

Everything a module exports must be imported by another production module (the only exception is `configureApp`, shared with the e2e suite). [knip](https://knip.dev) enforces this together with unused files and dependencies (`make unused`, the `Unused code (knip)` CI job; config in `knip.json`, the generated OpenAPI types are excluded).

### Repository access control

The repository is public. `make github-protect` (script: `infrastructure/github/apply.sh`, ruleset: `infrastructure/github/ruleset-main.json`) configures:

| Who                      | Access                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner (repository admin) | Pushes to `main` directly, merges without a pull request, no self-approval needed: the admin role is on the ruleset bypass list ("always"). Manages settings, environments, secrets, deployments. |
| Everyone else            | No write access, so no direct pushes. Contributes through forks and pull requests.                                                                                                                |

Ruleset "Protect main" (default branch) for everyone except the owner:

- Pull request required with **1 approval**; `CODEOWNERS` assigns every path to the owner, so the approval must come from the owner. A new push dismisses earlier approvals, and the last push must be approved by someone other than its author.
- Required status check **`CI passed`** (an aggregate job that is green only if every CI gate succeeded), with the branch up to date.
- No force pushes, no deletion of `main`.

Also applied: workflows from forks wait for owner approval before running; the default `GITHUB_TOKEN` is read-only and cannot approve pull requests; the `production` environment accepts deployments from `main` only. `make github-verify` prints the effective settings.

Local git hooks (husky, installed by `pnpm install`): `pre-commit` runs Prettier and ESLint on staged files (lint-staged); `pre-push` runs the format check, lint, typecheck and tests. They also apply to the owner's direct pushes, which bypass the server-side ruleset; `--no-verify` skips them deliberately.

### GitHub setup

Deployment is off until the repository variable **`DEPLOY_ENABLED`** is `true` (Settings → Secrets and variables → Actions → Variables). Set it after the first manual deploy, together with the environment variables below.

1. Create an environment named **`production`** (Settings → Environments). Optionally require reviewers and restrict it to `main`.
2. Add these environment **variables** (not secrets; none of them are sensitive) from `terraform output`:
   - `AWS_DEPLOY_ROLE_ARN` = `github_deploy_role_arn`
   - `ECR_REPOSITORY` = repository name, e.g. `task-platform/api`
   - `LAMBDA_FUNCTION_NAME` = `lambda_function_name`
3. Add these environment **secrets** to `production` (the Cognito test users of the live checks, see [Live checks after deploy](#live-checks-after-deploy)): `E2E_USERNAME`, `E2E_PASSWORD` (the e2e user, used by both live checks), `E2E_OTHER_USERNAME`, `E2E_OTHER_PASSWORD` (the second user, for the isolation checks). All four are **required**: without them the `deploy` and `live-browser-check` jobs fail before doing anything.
4. The `docker` and `deploy` jobs use `ubuntu-24.04-arm` runners. If they are not available for your repository or plan, switch to `ubuntu-24.04` and add `docker/setup-qemu-action` (slower emulated build).

---

## Deployment

**Backend:** merge to `main`; CI deploys if verification passes. Manual alternative after `make aws-login`: `make deploy` (asks for confirmation, refuses uncommitted changes). Infrastructure changes: `make terraform-plan`, review, `make terraform-apply`.

**Frontend: Cloudflare Pages** (Git integration, no workflow needed):

| Setting                | Value                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework preset       | None                                                                                                                                                                      |
| Build command          | `pnpm --filter @task-platform/web... build` (Pages runs `pnpm install` itself first, detecting pnpm from `packageManager`)                                                |
| Build output directory | `apps/web/out`                                                                                                                                                            |
| Root directory         | `/` (repository root)                                                                                                                                                     |
| Environment variables  | `NEXT_PUBLIC_API_URL` = Function URL without trailing slash; `NEXT_PUBLIC_COGNITO_DOMAIN`, `NEXT_PUBLIC_COGNITO_CLIENT_ID` from `terraform output`; `NODE_VERSION` = `26` |

Preview branches: **None** (Settings → Builds → Branch control). Previews could not reach the API anyway (CORS) and would only spend the 500 free builds a month.

**Security headers.** `pnpm --filter @task-platform/web build` ends with `scripts/write-headers.mjs`, which writes `out/_headers` for Cloudflare Pages: a Content-Security-Policy whose `connect-src` allows only the API origin (`NEXT_PUBLIC_API_URL`) and the Cognito domain (`NEXT_PUBLIC_COGNITO_DOMAIN`, for the token exchange), `frame-ancestors 'none'` / `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and a one-year immutable cache for `/_next/static/*`. There is no `'unsafe-inline'`. The Next.js static export bootstraps React with inline scripts and a static host cannot issue per-request nonces, so the script reads every exported page after `next build` and allows exactly those inline scripts by their SHA-256 hashes (`script-src 'self' 'sha256-…'`). Cloudflare Pages builds the site and writes `_headers` in the same build, so the hashes always match the deployed HTML. `style-src` is `'self'` only: the app uses its own 404 page (`src/app/not-found.tsx`) because Next's default one ships inline styles. No third-party script or style source is allowed. The `browser` CI job checks this on every run: Playwright serves the export with this header file and fails on any CSP violation (with the hashes removed the app does not start), and the `live-browser-check` job does the same against the deployed site. `scripts/write-version.mjs` writes `out/version.txt` with the commit (`CF_PAGES_COMMIT_SHA`), so CI can wait for Pages to serve the commit it just deployed.

Then add the Pages URL (for example `https://task-platform.pages.dev`, plus any custom domain) to `cors_allowed_origins` and apply. Preview deployments use different origins (`<hash>.task-platform.pages.dev`), so they are blocked by CORS unless you add them explicitly. That is deliberate: Function URL CORS does not support wildcard subdomains.

---

## Cost considerations

Prices below come from the official AWS pricing pages (checked December 2026). Those pages show **US East** examples and do not give eu-north-1 figures, so read the numbers as an order of magnitude and confirm them in the [AWS Pricing Calculator](https://calculator.aws/) for eu-north-1.

| Item                    | Driver                | Expected | Notes                                                                                                                                                                                        |
| ----------------------- | --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lambda                  | requests + GB-seconds | ~$0      | Free tier: 1M requests and 400,000 GB-s per month. Beyond that, $0.20 per 1M requests. arm64 is cheaper per GB-s than x86                                                                    |
| Function URL            | —                     | $0       | No separate charge; it replaces API Gateway                                                                                                                                                  |
| ECR storage             | GB-month of images    | cents    | $0.10/GB-month example rate. The 500 MB/month ECR free tier applies only to new ECR customers for one year. The lifecycle policy keeps 3 images; pulls to Lambda in the same region are free |
| CloudWatch Logs         | GB ingested + stored  | ~$0      | 5 GB/month free (ingestion, storage, Insights scans). One short line per request and 7-day retention                                                                                         |
| AWS Budgets             | —                     | $0       | Monitoring and notifications are free                                                                                                                                                        |
| CloudWatch alarms + SNS | alarms, emails        | $0       | 10 standard alarms and 1,000 SNS email notifications per month are free; five alarms are used (flood, errors, throttles, latency, kill switch)                                               |
| Kill switch             | events, transitions   | $0       | EventBridge events from AWS services are free; Step Functions has 4,000 free state transitions a month and a trip uses 2                                                                     |
| S3 (Terraform state)    | GB-month + requests   | ~$0      | eu-north-1: $0.023/GB-month, $0.005 per 1,000 PUT, $0.004 per 10,000 GET (AWS Pricing API). ~15 MB with versions and a few hundred requests a month: under $0.01                             |
| Cognito                 | monthly active users  | $0       | Essentials tier: 10,000 MAU free per month, not limited to 12 months (Google sign-in included). Verification emails use Cognito's built-in sender: free, 50 emails/day                       |
| MongoDB Atlas M0        | —                     | $0       | 512 MB storage, shared resources, limited connections and throughput, no backups/SLA                                                                                                         |
| Cloudflare Pages        | builds                | $0       | Free plan limits apply (builds per month, files per site)                                                                                                                                    |

**Billing risks:**

- **The public URL is the main risk.** Task routes need a token, but anyone can sign up and unauthenticated requests still invoke Lambda (rejected in milliseconds, without a database call). A flood of requests costs Lambda time and log volume. The account concurrency quota (10) bounds parallelism, but not the total number of requests: at full concurrency that is roughly $1 an hour. The **kill switch** stops this within about 5–10 minutes (alarm period plus CloudWatch delay) by switching the API off; budgets and the hourly alarm only email.
- Cold starts add latency and billed time. Check the current Lambda pricing page for how the INIT phase is billed. The app is a single esbuild bundle (no `node_modules` in the image), initialised during the INIT phase, with 1024 MB memory; see [Cold start](#cold-start).
- Nothing in the stack is always-on: no NAT Gateway, ALB, API Gateway, EC2, RDS, provisioned concurrency or KMS customer keys.

---

## Flood protection (kill switch)

The API is a public Lambda Function URL: it has no rate limiting, and every request, even one rejected with 401, is a paid invocation. To keep a flood from running up the bill unnoticed, a kill switch switches the API off automatically (`infrastructure/terraform/kill-switch.tf`).

**How it works**

```
CloudWatch alarm  ──ALARM──▶  EventBridge rule  ──▶  Step Functions  ──▶  lambda:PutFunctionConcurrency
(Invocations > 3000 in 5 min)  (this alarm only)       (state machine)       (reserved concurrency = 0)
```

1. The alarm `task-platform-prod-api-kill-switch` sums API invocations over 5 minutes.
2. When the sum exceeds the threshold, its change into `ALARM` is an EventBridge event. The rule matches only this alarm and only the transition into `ALARM`.
3. The rule starts a Step Functions state machine that calls `PutFunctionConcurrency` with 0 through the AWS SDK integration (retried 3 times). There is no custom code to maintain.
4. With a reserved concurrency of 0, Lambda throttles every request: callers get **HTTP 429**, nothing runs, nothing is billed for compute. The website shows the API as offline.
5. The alert address (`budget_alert_email`) gets the alarm email, so you know why the API stopped answering.

**Threshold.** `kill_switch_invocations_per_5min`, default **3000** (about 10 requests per second for 5 minutes). For comparison: the busiest 5 minutes so far had 43 invocations (CI e2e runs plus manual checks), and one user actively adding and deleting tasks makes about 30–60 (health polling every 30 s, each change, and the list refetch after it). So 30 such users stay around 1000–1800, and it takes roughly 50–100 at the same moment to come close. A flood at 50 requests per second crosses it in about a minute. Values below 100 are rejected. Raise it when real traffic grows.

**When it has fired**

```bash
make api-status   # "SWITCHED OFF by the kill switch" or "on"
# Look at what caused it first: request lines in the log group, by path and status
aws logs tail /aws/lambda/task-platform-prod-api --since 1h --format short
make api-enable   # asks for confirmation, removes the reserved concurrency of 0
```

If the flood continues, the switch fires again at the next 5-minute window over the threshold. A `terraform apply` also switches the API back on: the plan then shows `reserved_concurrent_executions` changing from 0, so check `make api-status` before applying during an incident. A deploy while the API is switched off fails its health check and rolls back.

**Limits of this protection**

- It trades a bill for downtime: during a flood the API is offline for everyone until re-enabled. It does not tell good clients from bad ones.
- A flood is detected after the 5-minute period ends plus CloudWatch's delay, so up to about 10 minutes of traffic still runs. With the concurrency quota of 10, that is at most a few tens of cents.
- Real per-client filtering (rate limits by IP, bot rules) needs AWS WAF with CloudFront or API Gateway in front, which costs money; see [Assumptions and limitations](#assumptions-and-limitations).

**Cost:** $0. One more standard alarm (10 are free), EventBridge events from AWS services are free, and a trip uses 2 of the 4,000 free Step Functions state transitions a month.

---

## Assumptions and limitations

**Assumptions**

- Region `eu-north-1`: the AWS account uses the new account experience, where a project is limited to its home Region (`eu-west-1` from the original brief returns AccessDenied; more Regions need "advanced features", which remove the spend limit). Single environment (`prod`), one operator running Terraform from a laptop; the state is in S3 with locking.
- Low traffic. Anyone may sign up; there are no roles or admin users.
- Atlas M0 is acceptable for availability and durability (no backups on M0).

**Known limitations and unimplemented functionality**

- Tasks are private to their owner; there is no sharing, update or search.
- A session belongs to one tab (refresh token in `sessionStorage`): a new tab signs in again, which is one click while the Cognito session cookie is valid. Sessions end 30 days after sign-in at the latest.
- Cognito's default email sender is limited to 50 emails a day (sign-up codes, password resets). More needs SES.
- Google sign-in is optional: it needs a Google OAuth client (`google_client_id` / `TF_VAR_google_client_secret`, redirect URI = `terraform output google_redirect_uri`) and `NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED=true`.
- **No per-client rate limiting.** Function URLs have no throttling or WAF; the concurrency quota limits parallelism and the kill switch stops a flood, but by taking the whole API offline until someone re-enables it (a denial of service is traded for a bounded bill). Filtering by IP needs AWS WAF with CloudFront or API Gateway in front (paid).
- **MongoDB network access:** Atlas M0 does not support private endpoints or VPC peering, and Lambda outside a VPC has no fixed egress IP. A fixed IP would need a VPC + NAT Gateway (about $30+/month), more than the rest of the stack together. So the realistic option is an Atlas IP access list entry of **`0.0.0.0/0`**. That means the database is reachable from the internet and protected only by credentials and TLS. Mitigations: a long random password, a database user with `readWrite` on this database only, TLS (default with `mongodb+srv`), and regular credential rotation. This is a deliberate, documented trade-off, not a solved problem. Moving to Atlas M10+ with PrivateLink, or adding a NAT Gateway, removes it at a monthly cost.
- The connection string is an SSM SecureString read once per cold start (about +30 ms module loading for the AWS SDK, plus one SSM call). Anyone allowed `ssm:GetParameter` with decryption in the account can read it; the Lambda role may read only this parameter.
- The health endpoint is a liveness check. It does not verify database connectivity, to keep it cheap and independent of Atlas.
- Cloudflare Pages preview deployments are not allowed by CORS (see Deployment).

**Future improvements**

- Automated dependency updates. Not set up yet: for a project this size it is mostly noise. Renovate is the likely choice (grouping, schedules, automerge of patch updates after green checks, pnpm catalog support); Dependabot is built into GitHub and simpler, but less flexible. Until then, CI fails on high-severity advisories (`pnpm audit`).
- HttpOnly-cookie sessions, see [Known technical debt](#known-technical-debt).

**Version decisions**

- **Prisma 6.19**, not 7.x: Prisma 7 needs a driver adapter and there is none for MongoDB. Verified locally: `generate` and `db push` work, every query fails.
- **TypeScript 6.0**, not 7.x: the TS 7 native compiler is not supported by Nest CLI or ts-jest.
- **NestJS 12** is ESM-only, so the API is an ES module and Jest runs in ESM mode.

---

## Known technical debt

### Tokens are readable by JavaScript (temporary, until the project has its own domain)

> **Temporary decision.** The current token storage was chosen knowingly as technical debt. It is to be replaced by HttpOnly cookies once the project has its own domain name.

**What the problem is.** The browser keeps the refresh token in `sessionStorage` and the access token in memory. Any script that runs on the page can read both. That needs an XSS hole first: the CSP allows no inline or third-party scripts (hashes only) and React escapes output, so this is a second line of defence that is missing, not an open hole. The impact is limited too: a stolen refresh token works for one tab's session until the next renewal (rotation), sign-out revokes it, and it never outlives 30 days.

**What the fix is.** Tokens in **HttpOnly, Secure, SameSite cookies**, which scripts cannot read. The browser then sends the cookie, and the server (not the page) talks to Cognito.

**Why it is not done now.** Such cookies must be set by a server on the same site as the page:

- The site is `task-platform.pages.dev` and the API is `*.lambda-url.eu-north-1.on.aws`. These are different sites (both are public suffixes), so a cookie set by the API is a third-party cookie, and Safari and Firefox block those by default.
- Cloudflare Pages Functions (a backend-for-frontend on the same origin) would solve it today, but they add a second runtime with its own local tooling (Wrangler), secrets and tests. That is more complexity than this project should carry.

**Plan once a domain exists** (for example `app.example.com` and `api.example.com`):

1. Point the API at the domain (Lambda Function URL behind a custom domain, e.g. CloudFront on its free tier).
2. Move the code exchange, renewal and sign-out into the API: `/auth/callback` sets an HttpOnly `SameSite=Lax` cookie with the refresh token for `api.example.com`, `/auth/refresh` returns a short-lived access token (or the API reads the session cookie directly).
3. Make the Cognito app client confidential (a client secret in SSM, used only by the API), drop tokens from the web app, and add CSRF protection for cookie-authenticated requests.

## Scalability

The bottleneck at roughly 10× load is the database, not Lambda:

1. **MongoDB Atlas M0** has a small connection limit and shared throughput. Each Lambda environment keeps its own pool, so concurrency × pool size must stay below the limit. Steps: put `maxPoolSize=2..5` in the URL, raise reserved concurrency carefully, then move to a dedicated tier (M10+), which also unlocks backups and private networking.
2. **Lambda:** raise reserved concurrency (request a quota increase on new accounts). If cold starts matter for latency, use a smaller image or more memory. Use provisioned concurrency only with a real latency SLO (it has a recurring cost).
3. **Abuse/cost:** authentication and the kill switch are in place; with real traffic, put CloudFront + WAF rate-based rules in front of the function URL (moderate cost) and raise `kill_switch_invocations_per_5min`.
4. **Frontend:** already on a CDN; no change needed.
5. **Operations:** add a staging environment once there is a real production, and an email alarm on the 5xx rate (needs a log metric filter on the request log).

---

## Observability

- **Logs:** each request produces one JSON line (`type: "request"`, `message` `request completed` or `request aborted`, method, path, status, `durationMs`, `requestId`, `userId`, timestamp). Errors are logged with name, message, stack and cause. Lambda adds `START/END/REPORT` lines with request ID, duration, billed duration, memory and init duration. Retention is 7 days.
- **Request tracing:** every response carries `x-request-id`. In Lambda it is the invocation's `awsRequestId`, the same id as Lambda's `START/END/REPORT` lines; locally it is a random UUID. The id lives in an `AsyncLocalStorage` request context, so `JsonLogger` adds `requestId` (and `userId`, the Cognito `sub`, once the token is verified) to every line written during that request: request line, error stack, framework logs. No ids are passed around by hand. The web app shows the id with server errors ("Reference: …"), so a user can report it:

  ```text
  fields @timestamp, level, message, path, statusCode, userId, error.stack
  | filter requestId = "<reference>"
  | sort @timestamp asc
  ```

  All requests of one user: `filter userId = "<cognito sub>"`.

- **Health:** `GET /health` (used by the deploy job and the frontend indicator).
- **Alarms (email):** more than `alarm_invocations_per_hour` invocations in an hour, any function error, and the kill switch alarm, which also switches the API off (see [Flood protection](#flood-protection-kill-switch)). `make api-status` shows whether the API is switched off.
- **Investigating errors:**

  ```bash
  aws logs tail /aws/lambda/task-platform-prod-api --follow --since 30m
  ```

  CloudWatch Logs Insights:

  ```text
  fields @timestamp, method, path, statusCode, durationMs, message, cause
  | filter level = "error" or statusCode >= 500
  | sort @timestamp desc
  | limit 50
  ```

  Latency: `filter type = "request" | stats avg(durationMs), pct(durationMs, 95) by path`. Cold starts: `filter @type = "REPORT" and ispresent(@initDuration)`.

- **503s:** database unreachable. Check the Atlas status page, the IP access list and credentials. The `cause` field shows the driver error.
- **Post-deploy e2e:** after the health check, the deploy job runs `apps/api/scripts/e2e-live.sh` as two real Cognito users (required GitHub `production` secrets `E2E_USERNAME` / `E2E_PASSWORD` and `E2E_OTHER_USERNAME` / `E2E_OTHER_PASSWORD`; the deploy role may call `cognito-idp:AdminInitiateAuth` on this pool only, and the web client allows `ADMIN_USER_PASSWORD_AUTH`, which needs IAM credentials and cannot be used from a browser). It checks 401 without or with a forged token, create (trimmed title, no `ownerId`), list order, isolation in both directions (neither user lists or deletes the other's task: 404, and the task survives), 400s, delete and 404 on a second delete. Both e2e users were created with `admin-create-user` (pre-verified, no emails sent) and own only e2e tasks. A failure rolls the deploy back. Every task is titled `[e2e <run id>-<attempt>] …` and deleted afterwards, also by an `always()` cleanup step that removes only this run's namespace (see [Live checks after deploy](#live-checks-after-deploy)), so test data never stays in the database. Locally: `make e2e-live` (uses `AWS_PROFILE` and the credentials of both users in `apps/api/.env`).
- **Post-deploy browser check:** the `live-browser-check` job runs the Playwright live spec against the deployed site (see [Live checks after deploy](#live-checks-after-deploy)). A failure there does not roll back the API; its log and the uploaded Playwright report show the failing step.
- **Deployment failures:** the GitHub Actions log for the `deploy` job shows the step that failed. A failed health check or e2e check, a cancelled job and a timed-out job all trigger an automatic rollback to the previous image; the failed commit's image is then deleted from ECR, so the lifecycle policy (keep 3) only counts images that were live and never expires the running one. Check `aws lambda get-function --function-name task-platform-prod-api --query 'Configuration.[LastUpdateStatus,LastUpdateStatusReason]'`.

---

## AI utilization

This project was built with **Claude Code** (Claude Opus 5.5) working in the repository. The model proposed the architecture, wrote the code, tests, Terraform and workflow, and ran every check locally. A human set the requirements and owns the review and every cloud-affecting action: the AI ran a `terraform apply`, a `git push` or a change to the live API only after the human explicitly approved that specific action, and showed the plan first.

Real examples where an AI suggestion was checked and corrected during this work:

1. **Prisma 7 for MongoDB (rejected).** The first plan used the latest Prisma (7.10). `prisma validate`, `generate` and `db push` all succeeded, which looked like support. A runtime probe against a local MongoDB showed that Prisma 7 refuses to construct a client without a driver adapter, and no MongoDB adapter exists. Switched to Prisma 6.19.3 and confirmed create/count against MongoDB before writing the repository.
2. **Database-outage handling (refined).** The first version mapped Prisma codes P1001/P1002/P1008/P1017 to HTTP 503. Stopping MongoDB during a live run showed the request hanging for **30 s** and returning **500**: with MongoDB, an unreachable cluster surfaces as `P2010` with a "Server selection timeout" message after the driver's default timeout. Fixed by matching that error and documenting `serverSelectionTimeoutMS=5000` (below the 10 s Lambda timeout). Re-test: 503 after 5 s, automatic recovery when Mongo returns. Both cases are now unit-tested.
3. **Latest TypeScript (rejected).** The newest TypeScript (7.x, native compiler) was the default choice. Peer ranges showed ts-jest (`<7`), typescript-eslint and Next's ESLint config (`<6.1`), and Nest CLI (`~6.0`) do not support it, so TS 6.0.3 is used.
4. **Docker image size (refined).** The first image carried about 60 MB of Prisma WASM query engines for SQL databases, which a MongoDB client never loads. They are now removed in the build stage, and the RIE smoke test confirms the image still works.
5. **Budget pricing claim (corrected).** A Terraform comment stated "the first two budgets are free". Checking the AWS Budgets pricing page showed that budget monitoring is free and the "first two" rule applies to action-enabled budgets; the comment was corrected.
6. **Validation errors after moving from zod to class-validator (refined).** Switching the API to rs20-style DTO classes made the existing e2e tests fail: class-validator reports every failed rule, so a numeric title returned three issues where the zod contract returned one, and the length rule fired before the type rule. Fixed with `stopAtFirstError` and by ordering the decorators (they run bottom-up), which restored the previous one-issue-per-field contract that the web client relies on.

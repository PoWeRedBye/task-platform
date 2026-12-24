# Task Platform

[![CI](https://github.com/PoWeRedBye/task-platform/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/PoWeRedBye/task-platform/actions/workflows/ci.yml)

A small, production-oriented task manager: users sign up, list, create and delete their own tasks, and form teams: a user creates a group (and is its admin) and invites others by email. It runs **entirely on your machine**: no cloud account and no costs.

- **Services:** the task API and the identity service (groups, members, invitations), both NestJS 12 on PostgreSQL 18 through Prisma 7 (migrations), each with its own database. Shared Nest code (auth, errors, logging, config) lives in `libs/nest-common`.
- **Web:** Next.js 16 static export.
- **Auth:** [cognito-local](https://github.com/jagregory/cognito-local), an emulator of the Amazon Cognito user pool API: email + password sign-up with a confirmation code, access tokens checked by the API, refresh tokens, revocation. The code talks the real Cognito API, so it can move back to a real user pool by changing configuration.
- **Ops:** Docker Compose for Postgres and cognito-local, GNU Make as the single entry point, GitHub Actions with separate quality gates, Playwright browser tests and an end-to-end run against the real stack on every push.

> **Phase 2.** Until December 2026 the project ran in the cloud (AWS Lambda, Cognito, MongoDB Atlas, Cloudflare Pages, Terraform). Phase 2 moved it to local development and PostgreSQL and added the identity service with groups and invitations; see [History](#history). Next: richer tasks with attachments (MinIO as local S3) and assignment to group members, gRPC between services; see [Roadmap](#roadmap).

---

## Contents

- [Architecture](#architecture)
- [Local development](#local-development)
- [Testing](#testing): unit, HTTP, browser (Playwright), end-to-end against the stack
- [CI](#ci)
- [Assumptions and limitations](#assumptions-and-limitations)
- [Known technical debt](#known-technical-debt)
- [Roadmap](#roadmap)
- [Observability](#observability)
- [History](#history)
- [AI utilization](#ai-utilization)

---

## Architecture

```mermaid
flowchart LR
  user([Browser :3001])
  subgraph node[Node.js]
    web[Next.js dev server<br/>or static export]
    api[Task API :3000]
    identity[Identity service :3002]
  end
  subgraph docker[Docker Compose]
    cognito[cognito-local :9229<br/>user pool API + JWKS]
    pg[(PostgreSQL 18 :5432<br/>databases task_platform, identity)]
  end

  user -->|HTML/JS| web
  user -->|sign-up, sign-in, refresh, revoke<br/>user pool JSON API| cognito
  user -->|/tasks, /health + access token| api
  user -->|/me, /groups + access token| identity
  api -.->|signing keys JWKS, cached| cognito
  identity -.->|JWKS; GetUser for the verified email| cognito
  api -->|Prisma| pg
  identity -->|Prisma| pg
```

All ports are bound to `127.0.0.1`. The images are pinned by digest in `docker-compose.yml`. The two services do not call each other yet; both trust the same user pool, and the browser calls each directly. gRPC between them comes with task assignment (see [Roadmap](#roadmap)).

### Monorepo

pnpm workspaces, no build orchestrator. GNU Make is the single entry point for common commands.

```text
apps/api/                  task API (NestJS)
  src/main.ts              HTTP server
  src/app.module.ts        the service module: controllers, services, repository binding
  src/create-app.ts        app setup through nest-common's configureApp
  src/env-config.ts        environment config (nest-common's schema, default port 3000)
  src/controllers/         HTTP only: tasks (the health controller comes from nest-common)
  src/services/            business rules: TasksService
  src/repository/          TasksRepository (port, DI token) + PrismaTasksRepository
  src/interfaces/          domain types (Task, NewTask, CreateTaskInput)
  src/dto/request/         request DTOs with validation rules (CreateTaskRequestDto, TaskIdRequestDto)
  src/dto/response/        domain → HTTP contract mapping
  src/common/pagination/   the opaque keyset cursor
  src/database/            PrismaModule + PrismaService (pg driver adapter, lazy connect)
  test/e2e/, test/support/ HTTP tests over an in-memory repository; fakes and env setup
  prisma/schema.prisma     PostgreSQL schema; prisma/migrations/ the migrations (committed)
  prisma.config.ts         Prisma CLI config: schema, migrations, DATABASE_URL from .env
  scripts/                 export-openapi.mjs, e2e-stack.sh + e2e-stack.mjs (end-to-end run of both services)
apps/identity/             identity service (NestJS): groups, members, invitations; same layers as the API
  src/controllers/         me (profile, received invitations), groups (members, invitations)
  src/services/            GroupsService, InvitationsService; UserDirectory + CognitoUserDirectory (verified email)
  src/repository/          GroupsRepository (port, DI token) + PrismaGroupsRepository
  src/common/decorators/   @CurrentCaller() (user id + access token)
  prisma/                  schema (groups, memberships, invitations) + migrations, database `identity`
libs/nest-common/          shared Nest code, built to dist: configureApp, config schema, AuthGuard + @Public +
                           @CurrentUser, CognitoAccessTokenVerifier + JwksFetcher, AllExceptionsFilter, domain errors
                           (NotFound/Forbidden/Conflict), JsonLogger + request context, AppValidationPipe,
                           withDatabaseErrors, HealthController; testing/ (FakeAccessTokenVerifier, captureLogs)
apps/web/                  Next.js App Router, static export
  src/lib/api-client.ts    openapi-fetch client of the task API; the shared sender: token, timeout, one renewal
                           on 401, error mapping
  src/lib/identity-client.ts openapi-fetch client of the identity service (same sender)
  src/lib/auth.ts          sign-up, confirmation, sign-in, renewal, sign-out over the user pool API
  src/lib/auth-config.ts   build-time settings (NEXT_PUBLIC_COGNITO_ENDPOINT, _CLIENT_ID)
  src/lib/query-client.ts  TanStack Query defaults (one retry for network/5xx only, no refetch on focus)
  src/hooks/               useAuth, useAuthAction (auth requests as mutations), useTasks, useHealth,
                           useProfile, useGroup, useReceivedInvitations
  src/components/          one component per file: AppShell, AuthenticatedApp, AccountBar, SignedOutPanel,
                           SignInForm, SignUpForm, ConfirmSignUpForm, TaskBoard, TaskForm, TaskList,
                           TaskItem, TeamPanel, GroupPanel, CreateGroupForm, InviteForm, MemberList/Item,
                           PendingInvitationList/Item, ReceivedInvitations, ReceivedInvitationList/Item,
                           SingleFieldForm, ActionButton, HealthIndicator, LoadingPanel, ErrorPanel,
                           EmptyState, QueryProvider
  test/support/            shared test fixtures (@test/support/fixtures) and the query wrapper (@test/support/query)
  e2e/                     Playwright: app.spec.ts, support/ (fake backend, static server, fixtures)
  scripts/                 write-headers.mjs (_headers with the CSP), security-headers.mjs
libs/api-types-generator/  OpenAPI documents of both services + types generated by openapi-typescript (committed)
libs/tsconfig/             shared compiler presets: base, backend (NestJS), library, next
libs/eslint-config/        shared ESLint (base, next-js) and Prettier (with import sorting) configs
infrastructure/local/      cognito-local seed: user pool, app client, issuer (copied into the volume once)
infrastructure/github/     repository ruleset and settings (make github-protect / github-verify)
docker-compose.yml         postgres (both databases), cognito-seed, cognito
.github/workflows/ci.yml   quality gates, browser tests, end-to-end run against the stack
.github/actions/setup/     shared install step (pnpm, Node, dependencies, Prisma client, API types)
.github/scripts/           coverage-summary.mjs (coverage table in the job summary)
.github/CODEOWNERS         every path owned by the repository owner
```

### Backend

Both services follow the same rules; what they share is in `libs/nest-common` (apps import it from its `dist`, built by `make libs`, `make install` and `make dev`).

- **Structure:** layer-first, one Nest module (`app.module.ts`), with a folder per layer in `src/`: `controllers/`, `services/`, `repository/`, `interfaces/`, `dto/`, each with an `index.ts` barrel, even where a folder holds a single file. Cross-cutting code lives in `src/common/` by kind, also one barrel per folder. Code in another folder is imported through its barrel (`'../services/index.js'`, enforced by ESLint); files of the same folder import each other directly. Specs sit next to the file they test. Request DTOs (`dto/request/`) and response DTOs (`dto/response/`) are classes with `class-validator` and `@nestjs/swagger` decorators.
- **Layers:** controllers only handle HTTP. `TasksService` holds the business rules. Services take domain types from `interfaces/`, never HTTP DTOs. Persistence goes through the abstract `TasksRepository` class, which is also the DI token. Only `PrismaTasksRepository` knows about Prisma, so services and controllers are tested without a database.
- **Validation:** a global `AppValidationPipe` (Nest `ValidationPipe` with `whitelist`, `transform`, `stopAtFirstError`) validates the DTO classes. `CreateTaskRequestDto` trims the title, then requires a non-empty string of at most 200 characters; unknown properties are stripped; non-object bodies are rejected. `TaskIdRequestDto` rejects ids that are not UUIDs with 400 before the database is touched. Errors keep the `{ path, message }` issue format, one issue per field.
- **API contract (as in rs20):** the DTO decorators produce an OpenAPI document (`src/swagger.ts`). `make api-types` exports it without a server or database (`apps/api/scripts/export-openapi.mjs`) and runs `openapi-typescript` into `libs/api-types-generator`. The web app calls the API through `openapi-fetch` typed by those generated `paths`, and reads contract limits (such as the 200-character title) from the generated document. CI regenerates the types and fails if the committed files are stale. Swagger UI: `http://localhost:3000/docs`.
- **Authentication:** a global `AuthGuard` requires a valid **access token** of the user pool (`Authorization: Bearer …`) on every route except `@Public()` ones (`/health`). `CognitoAccessTokenVerifier` checks signature, issuer (`COGNITO_ISSUER`), expiry, `token_use=access` and `client_id` with `aws-jwt-verify`'s `JwtVerifier`. The signing keys come from `<issuer>/.well-known/jwks.json` and are cached. They are downloaded by `JwksFetcher` with the global `fetch`, because the library's own fetcher speaks only HTTPS and cognito-local serves plain HTTP. Missing or invalid token (malformed, missing claims, bad signature, expired, wrong client or token use, unknown key id) → 401. Failure to download or use the signing keys → 503, so an outage of the user pool is never reported to users as a bad token.
- **Ownership:** each task stores `ownerId` (the user's `sub`). Every repository query filters by it, so a user only lists and deletes their own tasks. Deleting another user's task returns the same **404** as a missing one, so task ids of other users cannot be probed. `ownerId` is never returned by the API.
- **Errors:** every non-2xx response has the shape `{ statusCode, error, message, issues? }`. Unexpected errors return a generic 500 and are logged with the stack trace server-side only. 5xx responses never carry details. When the database is unreachable (Prisma connection error codes), the API returns **503**.
- **Limits:** JSON bodies are capped at 10 KB (413 above that). `GET /tasks` returns one page, newest first: `limit` 1–100 (default 20); the cursor of the next page comes in the `X-Next-Cursor` response header (absent on the last page) and goes back as `?cursor=`. Keyset pagination on `(createdAt, id)`, backed by the index `(owner_id, created_at desc, id desc)`: pages never skip or repeat a task when tasks are added or deleted in between, and a cursor is opaque and only says where a page starts, so it cannot reach another user's tasks. The web app shows a **Load more** button while older tasks exist.
- **Request logging:** a middleware writes one JSON line per request when the response closes: `timestamp`, `method`, `path` (without the query string), `statusCode`, `durationMs`, `requestId`, `userId`. It also covers 404s, body-parser errors and requests the client aborted (`message: "request aborted"`). The lines are info level, so `LOG_LEVEL=warn` turns them off. Bodies, headers and query strings are never logged.

| Endpoint                    | Success                                                                                 | Errors                                               |
| --------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET /health` (public)      | `200 {"status":"ok","uptime":12}`                                                       | none (it does not touch the database)                |
| `GET /tasks?limit=&cursor=` | `200 [{id,title,createdAt}]` (one page of the caller's), `X-Next-Cursor` header if more | 400 (bad `limit`/`cursor`), 401, 503                 |
| `POST /tasks`               | `201 {id,title,createdAt}`                                                              | 401, 400 validation or bad JSON, 413, 503            |
| `DELETE /tasks/:id`         | `204` (no body)                                                                         | 401, 400 malformed id, 404 unknown or not yours, 503 |

### Identity service

`apps/identity` (:3002, database `identity`) manages teams. Rules:

- A user is in **at most one group**. Whoever creates a group is its **admin** (`groups.admin_id`); everyone who joins is a member. There are no other roles.
- The admin **invites by email address**. An invitation is stored (lower-case address, unique per group); it is not sent anywhere. When a user with that address signs in, `GET /me/invitations` lists it, and they accept or decline it. The address comes from the user pool (`GetUser` with the caller's own access token), not from the request, and an address the user pool marks as unverified is refused, so nobody can claim an invitation for an address that is not theirs.
- Accepting works only for a user without a group. A group holds at most 50 members and pending invitations together.
- The admin removes members, revokes invitations and deletes the group (which removes its memberships and invitations). A member can leave; the admin cannot leave without deleting the group. Every group route answers **404** to a non-member, so group ids cannot be probed; an action a member is not allowed to do answers 403.
- Tasks do not use groups yet: assigning tasks to members comes next (see [Roadmap](#roadmap)).

| Endpoint                                            | Success                                                 | Errors                                                                           |
| --------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /me`                                           | `200 {id,email,group}` (`group` null if none)           | 401, 403 (no or unverified email), 503                                           |
| `GET /me/invitations`                               | `200 [{id,groupId,groupName,invitedByEmail,createdAt}]` | 401, 503                                                                         |
| `POST /me/invitations/:invitationId/accept`         | `200 {id,name,isAdmin,createdAt}`                       | 404, 409 (already in a group, group full)                                        |
| `DELETE /me/invitations/:invitationId`              | `204` (declined)                                        | 404                                                                              |
| `POST /groups`                                      | `201 {id,name,isAdmin:true,createdAt}`                  | 400 (name empty or over 100 characters), 409 (already in a group)                |
| `DELETE /groups/:groupId`                           | `204`                                                   | 403 (not the admin), 404                                                         |
| `GET /groups/:groupId/members`                      | `200 [{userId,email,isAdmin,joinedAt}]`                 | 404 (not a member)                                                               |
| `DELETE /groups/:groupId/members/:userId`           | `204` (removed, or left with one's own id)              | 403, 404, 409 (the admin leaving)                                                |
| `GET /groups/:groupId/invitations`                  | `200 [{id,email,createdAt}]`                            | 403, 404                                                                         |
| `POST /groups/:groupId/invitations`                 | `201 {id,email,createdAt}`                              | 400 (bad address), 403, 404, 409 (already a member, already invited, group full) |
| `DELETE /groups/:groupId/invitations/:invitationId` | `204`                                                   | 403, 404                                                                         |

Every route also answers 401 without a valid access token and 503 when the database or the user pool is unreachable; `GET /health` is public. Swagger UI: `http://localhost:3002/docs`.

### Frontend

A static export with no Node server, so no SSR, route handlers or server actions. Sign-in happens in the app's own forms, which call the user pool API (`src/lib/auth.ts`, the same JSON calls the AWS SDK makes: `SignUp`, `ConfirmSignUp`, `InitiateAuth`, `RevokeToken`). cognito-local has no hosted login pages, so the earlier redirect flow (managed login + PKCE) was replaced.

- **Create account:** email and a password of at least 12 characters. The form checks the length itself, because cognito-local does not enforce the pool's password policy. Then the **confirmation code**: cognito-local prints it to its log instead of sending email; `make auth-codes` shows it. Signing in to an unconfirmed account leads to the code form too.
- **Sign in:** `InitiateAuth` with `USER_PASSWORD_AUTH`. A wrong password and an unknown email get the same message, so the form does not reveal which accounts exist.
- **Tokens:** the access token lives only in memory; the ID token is read once for the user's id and email. The refresh token is kept in `sessionStorage`: a reload of the tab restores the session, a new tab signs in again. The session is renewed with `REFRESH_TOKEN_AUTH` a minute before the access token expires, and when the API answers 401: the request is retried once with the new token, and parallel requests share one renewal. cognito-local does not rotate refresh tokens; a rotated one (real Cognito) would be stored.
- **Sign out:** forgets the tokens and revokes the refresh token with `RevokeToken`, which also invalidates the access tokens issued from it. A renewal that finishes after sign-out stores nothing.
- A refresh token the user pool no longer accepts signs the user out with "Your session has expired". If the user pool cannot be reached, the refresh token is kept, so a reload can still restore the session. User pool errors map to fixed messages, never to raw error text.
- See [Known technical debt](#known-technical-debt) for why tokens are still readable by scripts on the page.

`AppShell` shows the health badge and either the sign-in panel or `AuthenticatedApp` (account bar, `TeamPanel` and `TaskBoard`). `TeamPanel` shows the user's group (members; for the admin also the invite form, pending invitations with **Revoke**, **Remove** per member and **Delete group**; for a member **Leave group**), or, without a group, the **Create a group** form and the received invitations with **Join** and **Decline**. Its queries share the key root `['identity', userId]` (`profile`, `received`, `members`, `invitations`); every change updates the cache at once and invalidates what it affects, and joining, creating or leaving a group refetches everything of that user. Server data goes through TanStack Query: `useTasks` (query `['tasks', userId]`; a create or delete updates the cache at once and then invalidates the query, so the list is fetched again and also shows changes made in another tab), `useHealth` (polls `/health` every 30 s while the tab is visible), and the sign-in, sign-up and confirmation requests run as mutations (`useAuthAction`). Every button that sends a request is disabled while it runs, and a ref guard drops clicks that arrive before that re-render, so a pressed-many-times button sends one request. `TaskBoard` picks `LoadingPanel`, `ErrorPanel` (with retry), `EmptyState` or `TaskList`. The task board is keyed by the user id, so a different user signing in never sees the previous user's tasks. The layout is responsive down to 320 px.

**Security headers.** `pnpm --filter @task-platform/web build` ends with `scripts/write-headers.mjs`, which writes `out/_headers` (the format static hosts such as Cloudflare Pages or Netlify read): a Content-Security-Policy whose `connect-src` allows only the task API, the identity service and the user pool endpoint, `frame-ancestors 'none'` / `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. There is no `'unsafe-inline'`: the static export bootstraps React with inline scripts, and the script allows exactly those by their SHA-256 hashes. `style-src` is `'self'` only (the app has its own 404 page because Next's default one ships inline styles). The Playwright tests serve the export with this header file and fail on any CSP violation.

Conventions: one component per file, props as `interface <Component>Props` taken as `Readonly<…>`, async handlers passed directly (`onClick={handleDelete}`) and catching their own errors, no props or parameters that exist only for tests. `NEXT_PUBLIC_*` values are inlined at build time.

### Database

PostgreSQL 18 in Docker, one database per service: `task_platform` (task API) and `identity`. Prisma 7 with the `prisma-client` generator (ESM output in `src/generated` of each app, gitignored) and the `@prisma/adapter-pg` driver adapter. `prisma migrate deploy` creates a missing database, so `make up` needs no setup step.

The identity schema has `groups` (id, name, admin id), `memberships` (the user id is the primary key: one group per user; cascade on group delete) and `invitations` (unique per group and email, indexed by email for the invitee's list). The task schema (`apps/api/prisma/schema.prisma`) has one table, `tasks`: `id` UUID v7 (generated by Prisma, time-ordered), `owner_id`, `title`, `created_at timestamptz(3)`, and the index `(owner_id, created_at desc, id desc)` for the owner's pages.

Schema changes go through **Prisma Migrate**: edit the schema, run `make db-migrate NAME=<what_changed>` (`APP=identity` for the identity schema; creates and applies `prisma/migrations/<timestamp>_<name>/migration.sql`), commit the migration with the code. `make up` applies pending migrations (`prisma migrate deploy`), and so does the CI end-to-end job. The Prisma CLI reads `DATABASE_URL` from the app's `.env` (`prisma.config.ts`).

---

## Local development

### Prerequisites

- Node.js 26 (`nvm install && nvm use`).
- pnpm 12.30.1 (`npm i -g pnpm@12.30.1`), the version in `packageManager` (`package.json`); CI reads that field.
- Docker (Desktop) with Compose v2.
- GNU Make. On macOS, if `/usr/bin/make` fails with an Xcode error, use `gmake` (`brew install make`) or repair the developer tools with `sudo xcode-select --switch /Library/Developer/CommandLineTools`.
- `jq` and `curl` (for `make e2e-stack`).

### Install and run

```bash
make install   # deps, shared libs, Prisma clients, Chromium; creates apps/api/.env, apps/identity/.env, apps/web/.env.local
make dev       # starts Postgres + cognito-local, applies migrations, then API :3000, identity :3002 and web :3001
```

Open http://localhost:3001, choose **Create account**, then `make auth-codes` for the confirmation code. To try teams, create a second account in a private window, invite its address from the first one, and join from the second.

| Command                 | What it does                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `make up` / `make down` | start (and migrate both databases) / stop Postgres and cognito-local; data stays in Docker volumes |
| `make reset`            | delete all local tasks, groups and users (asks first) and start fresh                              |
| `make auth-codes`       | the sign-up confirmation codes cognito-local "emailed"                                             |
| `make db-migrate NAME=` | create and apply a migration after changing `schema.prisma` (`APP=identity` for the identity one)  |
| `make libs`             | rebuild `libs/nest-common` and the API types after changing them (the apps import their `dist`)    |
| `make e2e-stack`        | end-to-end run against both running services (see [Testing](#end-to-end-against-the-stack))        |

**cognito-local** starts from the seed in `infrastructure/local/cognito`: user pool `local_taskplatform` (email as username, 12-character minimum), app client `taskplatformweb` (password and refresh-token flows), issuer `http://localhost:9229/local_taskplatform`. The `cognito-seed` service copies the seed into the empty volume once; after that the volume is the user database (`make reset` empties it). It is a local emulator: it stores passwords in plain text inside the volume and does not enforce the password policy, so it is for development only.

### Environment variables

API (`apps/api/.env`, from `.env.example`; already correct for the local stack):

| Variable             | Default                 | Purpose                                                                          |
| -------------------- | ----------------------- | -------------------------------------------------------------------------------- |
| `DATABASE_URL`       | — (required)            | `postgresql://…`; keep `connect_timeout` short (5) so an outage answers 503 fast |
| `COGNITO_ISSUER`     | — (required)            | `<user pool endpoint>/<pool id>`; the JWKS is read from `<issuer>/.well-known/…` |
| `COGNITO_CLIENT_ID`  | — (required)            | the app client; access tokens of other clients are rejected                      |
| `PORT`               | `3000`                  |                                                                                  |
| `CORS_ORIGINS`       | `http://localhost:3001` | comma-separated origins allowed to call the API                                  |
| `LOG_LEVEL`          | `info`                  | `debug`, `info`, `warn`, `error`                                                 |
| `PRISMA_LOG_QUERIES` | `false`                 | log query durations at debug level                                               |

Identity (`apps/identity/.env`): the same variables, with `DATABASE_URL` pointing at the `identity` database and `PORT` `3002`.

Web (`apps/web/.env.local`, from `.env.example`): `NEXT_PUBLIC_API_URL` (`http://localhost:3000`), `NEXT_PUBLIC_IDENTITY_URL` (`http://localhost:3002`), `NEXT_PUBLIC_COGNITO_ENDPOINT` (`http://localhost:9229`), `NEXT_PUBLIC_COGNITO_CLIENT_ID` (`taskplatformweb`). Without the last two the app shows "Sign-in is not configured".

Invalid or missing service configuration fails at startup with variable names only (values are never echoed).

---

## Testing

| Level                        | Where                                                     | Runs against                                                                         | Command                            | In CI           |
| ---------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------- | --------------- |
| Unit and component tests     | `*.spec.ts` (services, nest-common), `*.test.ts(x)` (web) | mocks and fakes, no database                                                         | `make test` / `make test-coverage` | `test` job      |
| HTTP tests                   | `apps/api/test/e2e`, `apps/identity/test/e2e`             | the full Nest HTTP stack with in-memory repositories                                 | part of `make test`                | `test` job      |
| Browser tests (Playwright)   | `apps/web/e2e`                                            | the production web build with its real CSP, fake API, identity service and user pool | `make e2e-web`                     | `browser` job   |
| End-to-end against the stack | `apps/api/scripts/e2e-stack.sh`                           | both running services, PostgreSQL and cognito-local, two real users                  | `make e2e-stack`                   | `stack-e2e` job |

```bash
make test            # all unit tests
make test-coverage   # with coverage; every package fails below 80 %
make lint            # ESLint (typescript-eslint strict type-checked everywhere, next/core-web-vitals, Sonar way)
make unused          # knip: unused files, exports, types and dependencies
make typecheck       # tsc --noEmit everywhere
make build           # production builds
make e2e-web         # browser tests (Playwright, Chromium)
make verify          # all of the above + Prettier check
make e2e-stack       # needs the stack and both services running (make dev)
```

### Unit and HTTP tests

Every source file with behaviour has a test next to it (`*.spec.ts` in the API, `*.test.ts(x)` in the web app), including small components, hooks, decorators, request DTOs and route pages. Barrels, interfaces, abstract classes, error classes, Nest modules and `main.ts` have none. Tests go through the public behaviour of a module; production code has no hooks for tests. Tests replace boundaries instead: `jest.mock('@/lib/api-client')` in the web app, `jest.spyOn` (stdout, clock, `crypto.randomUUID`, the aws-jwt-verify factory), the global `fetch` (the user pool API in the web app, the JWKS download in the API), Nest `overrideProvider`, and fresh module imports for module state. Web components and hooks that use TanStack Query render inside `@test/support/query` (a fresh query client per test, no retries).

No unit test needs a database. Unit tests mock the repositories or the Prisma delegates. The HTTP suites (`test/e2e/app.e2e.spec.ts` in both services) run the full HTTP stack (routing, body parsing, validation, error filter, logging) with in-memory repositories; the identity one also uses a fake user directory (`test.<id>` tokens have the address `<id>@example.test`) and walks through the group rules with three users. The token verifier is tested with a real RSA key pair: tokens signed in the test, the real `aws-jwt-verify` checks, and the JWKS download through a stubbed `fetch`.

### Browser tests (Playwright)

`make e2e-web` builds the production static export with test settings (`E2E_BUILD_ENV` in `apps/web/playwright.config.ts`), serves it the way a static host does (`e2e/support/static-server.ts` applies `out/_headers`, so the real CSP is enforced) and drives Chromium against a fake API, identity service and user pool (`e2e/support/fake-backend.ts` and `fake-identity.ts`, `page.route`). No real service is called. Every test also fails on a CSP violation or an uncaught page error (`e2e/support/test.ts`).

| Test (`e2e/app.spec.ts`)                                   | Checks                                                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| signed out: welcome page, API status and security headers  | the signed-out page, the health badge, CSP and the other headers from `_headers`                              |
| sign-in keeps only the refresh token, in sessionStorage    | password sign-in, nothing JWT-shaped in storage                                                               |
| a wrong password shows a message                           | the fixed message, still signed out                                                                           |
| create account, confirm with the code, then sign in        | password length check, sign-up, unconfirmed sign-in leads to the code form, wrong code, confirmation, sign-in |
| a slow sign-in is sent once                                | five clicks send one `InitiateAuth`                                                                           |
| tasks: validate, create, survive a reload, delete          | client-side validation, create, the session restored from the refresh token on reload, delete                 |
| a rejected access token is renewed and the request retried | a 401 renews the token once and repeats the request                                                           |
| a refresh token the user pool refuses ends the session     | an expired session returns to the welcome page with a notice                                                  |
| sign out revokes the refresh token                         | `RevokeToken`, then the welcome page                                                                          |
| unknown paths get the 404 page with status 404             | the static 404 page                                                                                           |
| a slow create or delete is sent once                       | five clicks on a slow API send one `POST` and one `DELETE`                                                    |
| after a create the list is fetched again                   | the query invalidation shows a task added elsewhere                                                           |
| older tasks load page by page                              | 20 tasks first, **Load more** follows the `x-next-cursor` header (CORS-exposed) to the rest                   |
| team: create a group, invite once, revoke, delete          | create a group, address validation, five clicks on a slow invite send one `POST`, revoke, delete the group    |
| team: join a group from a received invitation, then leave  | the invitation with who sent it, **Join**, member view (no invite form), **Leave group**                      |

`make e2e-web` rebuilds `apps/web/out` with the test URLs; run `make build` again before serving a local build. `make install` downloads Chromium.

### End-to-end against the stack

`apps/api/scripts/e2e-stack.sh` (`make e2e-stack`) checks the real thing: the running API, PostgreSQL and cognito-local. It creates two test users in cognito-local if they do not exist (`AdminCreateUser`, `AdminSetUserPassword`; local emulator users, the password is not a secret), signs both in with `InitiateAuth`, and runs `e2e-stack.mjs` with their access tokens against the task API and the identity service. 19 checks. Task API (11): public `/health` with a request id, 401 without or with a forged token, create (trimmed title, no `ownerId`), list order, paging with a cursor (and 400 for `limit=0`), **isolation in both directions** (the second user neither lists nor deletes the first user's task, which survives the attempt; the first user neither lists nor deletes a task of the second user; a foreign delete is the same 404 as a missing task), 400s, delete and 404 on a second delete. Every "is (not) listed" check and the cleanup follow the page cursors to the last page. Identity (8): public `/health` and 401 on `/me`; both users start without a group; the creator is the admin and a second group is refused (409); an outsider gets 404 on the members; the admin invites the second user by address (sent upper-case, stored lower-case; a second invitation is 409) and the second user sees it; accepting makes them a member, not an admin, and clears the pending invitation; a member can neither invite nor remove the admin (403); the admin removes the member and deletes the group.

**Test data namespace.** Every task and group of a run is named `[e2e <run id>] …`. In CI the run id is `<GitHub run id>-<attempt>` (`E2E_RUN_ID`); a local run makes up `local-<time>-<random>`. The run id may only contain letters, digits, `.`, `-` and `_`, and the namespace ends with `]`, so one namespace is never the prefix of another. The run deletes its own tasks and groups and nothing else; leftovers of an interrupted run are removed with `make e2e-stack-cleanup E2E_RUN_ID=<id>` (printed as `run [e2e …]`). A user is in one group at most, so a group left behind by an interrupted run would block the next run: the check "both users start without a group" then fails with the group's name, which contains the run id to clean up.

### No silent passes

A run is green only when every test ran and passed, and the CI log shows each test with its result:

| Where                       | A test that does not run or fails                                                                                                                                                                                                      | What the log shows                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Jest (`test` job)           | fails the job; `.skip`, `x…`, `.only` and `.todo` are lint errors; no `--passWithNoTests`, so an empty run fails                                                                                                                       | in CI (`verbose`) every test with ✓/✕ per file; each failed test is an error annotation                                        |
| Playwright (`browser` job)  | fails the job; **no retries**, so a test that failed once is never reported green as "flaky"; `test.only` fails in CI (`forbidOnly`), `.skip`, `.fixme` and `.describe.skip/fixme/only` are lint errors                                | every test with ✓/✘ (`list` reporter), failures as annotations, the HTML report as an artifact on failure                      |
| Stack e2e (`stack-e2e` job) | fails the job; a check after a failed one is reported as `NOT RUN`, and the run passes only if all checks ran and passed and the cleanup succeeded; both services must answer `/health` within 30 s or the job fails before the checks | one line per check: `PASS`, `FAIL` with the reason, or `NOT RUN`, then a summary line; the service and compose logs on failure |

The only step allowed to fail without failing the job is not a test: the full (dev) `pnpm audit` report.

### Coverage

At the time of writing (`make test-coverage`, the gate is 80 % in every Jest config):

| Package     | Tests | Statements | Branches | Functions | Lines  |
| ----------- | ----- | ---------- | -------- | --------- | ------ |
| api         | 106   | 100 %      | 85.2 %   | 100 %     | 100 %  |
| identity    | 120   | 100 %      | 82.1 %   | 100 %     | 100 %  |
| nest-common | 118   | 99.1 %     | 94.7 %   | 100 %     | 100 %  |
| web         | 256   | 99.9 %     | 94.5 %   | 100 %     | 99.8 % |

Plus 15 browser tests and the 19-check stack e2e. Excluded from service coverage: generated Prisma code and `src/main.ts` (process entrypoint, exercised by the stack e2e).

---

## CI

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and manually. Nothing is deployed.

| Job             | What it does                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`        | Prettier check (`pnpm run format:check`)                                                                                                                                                                                                                                                                                                                      |
| `lint`          | ESLint, type-aware, shared config from `libs/eslint-config`, including SonarSource's "Sonar way" rules (`eslint-plugin-sonarjs`: cognitive complexity ≤ 15). Findings appear as inline annotations on the PR diff                                                                                                                                             |
| `unused`        | knip: unused files, exports, types and dependencies (`pnpm run unused`)                                                                                                                                                                                                                                                                                       |
| `typecheck`     | `tsc --noEmit` in every package                                                                                                                                                                                                                                                                                                                               |
| `test`          | Jest with coverage; every package (API, identity, nest-common, web) fails below 80 % on any metric; every test with ✓/✕ in the log; a coverage table in the job summary; uploads the coverage reports. See [Unit and HTTP tests](#unit-and-http-tests)                                                                                                        |
| `build`         | Production builds: both services (`nest build`), the shared libs, static web export with the local stack's URLs                                                                                                                                                                                                                                               |
| `browser`       | **Playwright** (`make e2e-web`, 15 tests): the production web build with its real CSP in Chromium against a fake API, identity service and user pool; no retries; uploads the report on failure. See [Browser tests](#browser-tests-playwright)                                                                                                               |
| `api-types`     | Regenerates OpenAPI + client types of both services and fails if the committed files are stale                                                                                                                                                                                                                                                                |
| `audit`         | `pnpm audit --prod --audit-level high` blocks; the full (dev) audit is reported only                                                                                                                                                                                                                                                                          |
| `workflow-lint` | actionlint (with shellcheck) on the workflow files                                                                                                                                                                                                                                                                                                            |
| `stack-e2e`     | **End-to-end against the real stack:** `docker compose up --wait` (Postgres + cognito-local, the same compose file as locally), `prisma migrate deploy` for both databases, both built services started with `node`, then `e2e-stack.sh` as two users (19 checks, `PASS`/`FAIL`/`NOT RUN`). See [End-to-end against the stack](#end-to-end-against-the-stack) |
| `ci-passed`     | Green only if every job above succeeded. The one required status check of the `main` ruleset                                                                                                                                                                                                                                                                  |

Each gate is a separate job, so a pull request shows one status check per gate. Installation is shared through the composite action `.github/actions/setup`. A new push cancels an older pull-request run. Actions are pinned to commit SHAs, default `GITHUB_TOKEN` permissions are empty, checkout does not persist credentials, and workflows use `pull_request`, never `pull_request_target`. CI needs no secrets.

### Code quality rules (Sonar way without SonarQube)

`libs/eslint-config` enables `eslint-plugin-sonarjs` (maintained by SonarSource) with its `recommended` config, which mirrors the "Sonar way" profile: about 230 rules, including `cognitive-complexity` (max 15 per function). They run everywhere ESLint runs: the editor, the pre-commit hook and the `lint` CI job. No SonarQube server or token is involved.

Coverage: every package enforces 80 % statements, branches, functions and lines in their Jest config, so the same gate applies locally and in CI.

House rules on top of that (`libs/eslint-config/src/conventions.js`, partly taken from rs20):

- types are imported and exported on their own line (`import type { X } from 'm'`); `import { type X, y }` is an error;
- `_name` marks an intentionally unused parameter;
- one React component per file (`react/no-multi-comp`);
- async handlers are allowed in JSX attributes (`no-misused-promises` with `checksVoidReturn.attributes: false`);
- in the services and nest-common, other folders are imported through their `index.js` barrel (`no-restricted-imports`).

Everything a module exports must be imported by another production module (the only exception is `configureApp`, shared with the HTTP test suite). [knip](https://knip.dev) enforces this together with unused files and dependencies (`make unused`; config in `knip.json`).

### Repository access control

The repository is public. `make github-protect` (script: `infrastructure/github/apply.sh`, ruleset: `infrastructure/github/ruleset-main.json`) configures:

| Who                      | Access                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner (repository admin) | Pushes to `main` directly, merges without a pull request, no self-approval needed: the admin role is on the ruleset bypass list ("always"). Manages settings and secrets. |
| Everyone else            | No write access, so no direct pushes. Contributes through forks and pull requests.                                                                                        |

Ruleset "Protect main" (default branch) for everyone except the owner:

- Pull request required with **1 approval**; `CODEOWNERS` assigns every path to the owner, so the approval must come from the owner. A new push dismisses earlier approvals, and the last push must be approved by someone other than its author.
- Required status check **`CI passed`** (an aggregate job that is green only if every CI gate succeeded), with the branch up to date.
- No force pushes, no deletion of `main`.

Also applied: workflows from forks wait for owner approval before running; the default `GITHUB_TOKEN` is read-only and cannot approve pull requests. `make github-verify` prints the effective settings.

Local git hooks (husky, installed by `pnpm install`): `pre-commit` runs Prettier and ESLint on staged files (lint-staged); `pre-push` runs the format check, lint, typecheck and tests. They also apply to the owner's direct pushes, which bypass the server-side ruleset; `--no-verify` skips them deliberately.

---

## Assumptions and limitations

- Local only: one developer machine, the stack in Docker. Anyone with access to the machine's localhost can use the API and the emulator.
- Anyone may sign up and create a group. The only role is the group admin; there is no global admin.
- Tasks are private to their owner; groups do not affect tasks yet (assignment comes next). No task update or search yet.
- Invitations are not delivered: the invitee sees them after signing in with the invited address. The admin role cannot be handed over; to leave, the admin deletes the group.
- A session belongs to one tab (refresh token in `sessionStorage`): a new tab signs in again.
- cognito-local is an emulator: no emails (codes are in its log, `make auth-codes`), no resending of a code (`ResendConfirmationCode` is not implemented: if a code is lost, read it from the log), no password policy enforcement (the web form checks the length), no refresh-token rotation, passwords stored in plain text in the Docker volume. It speaks the Cognito API, so moving to a real user pool means changing `COGNITO_ISSUER`, `COGNITO_CLIENT_ID` and the web endpoint, and enforcing the policy there.
- The health endpoint is a liveness check. It does not verify database connectivity.

**Future improvements**

- Automated dependency updates. Renovate is the likely choice (grouping, schedules, automerge of patch updates after green checks, pnpm catalog support). Until then, CI fails on high-severity advisories (`pnpm audit`).
- HttpOnly-cookie sessions, see [Known technical debt](#known-technical-debt).

**Version decisions**

- **Prisma 7.10.1:** Prisma 7 needs a driver adapter, which PostgreSQL has (`@prisma/adapter-pg`, which brings its own `pg`). Prisma 8.0.1 came out on 2026-12-22, but `@prisma/client` and the adapters were still on 7.10.1 then.
- **TypeScript 6.0**, not 7.x: the TS 7 native compiler is not supported by Nest CLI or ts-jest.
- **NestJS 12** is ESM-only, so the API is an ES module and Jest runs in ESM mode.
- **aws-jwt-verify 5:** `JwtVerifier` (the generic verifier; `JwtRsaVerifier` is deprecated) with a custom JWKS fetcher for plain HTTP.

---

## Known technical debt

### Tokens are readable by JavaScript

> **Temporary decision.** The current token storage was chosen knowingly as technical debt. It is to be replaced by HttpOnly cookies once the app is served from its own domain again.

**What the problem is.** The browser keeps the refresh token in `sessionStorage` and the access token in memory. Any script that runs on the page can read both. That needs an XSS hole first: the CSP allows no inline or third-party scripts (hashes only) and React escapes output, so this is a second line of defence that is missing, not an open hole. Sign-out revokes the refresh token.

**What the fix is.** Tokens in **HttpOnly, Secure, SameSite cookies**, which scripts cannot read. The browser then sends the cookie, and the server (not the page) talks to the user pool.

**Why it is not done now.** Such cookies must be set by a server on the same site as the page, with a domain shared by the web app and the API. The identity service (see [Roadmap](#roadmap)) is the natural place for it: it can own sign-in, refresh and sign-out, keep the refresh token in an HttpOnly cookie and hand the page only a short-lived access token.

---

## Roadmap

Phase 2 (in progress):

1. ~~MongoDB → PostgreSQL~~ (done).
2. ~~Cloud resources removed, local development with Docker (Postgres, cognito-local)~~ (done). MinIO as local S3 comes with attachments.
3. ~~**Identity service** with team management~~ (done: groups, admin, invitations by email). Next: tasks get a description, attachments (stored in MinIO) and assignment to group members.
4. **gRPC** between the services.

---

## Observability

- **Logs:** both services write one JSON line per log entry to stdout (`make dev` shows them). Each request produces one line (`type: "request"`, `message` `request completed` or `request aborted`, method, path, status, `durationMs`, `requestId`, `userId`, timestamp). Errors are logged with name, message, stack and cause.
- **Request tracing:** every response carries `x-request-id` (a random UUID). The id lives in an `AsyncLocalStorage` request context, so `JsonLogger` adds `requestId` (and `userId`, the user's `sub`, once the token is verified) to every line written during that request: request line, error stack, framework logs. No ids are passed around by hand. The web app shows the id with server errors ("Reference: …"); find the request with `grep <reference>` in the service output.
- **Health:** `GET /health` (used by the frontend indicator and the CI end-to-end job).
- **503s:** database or user pool unreachable. `docker compose ps` shows whether Postgres and cognito-local are healthy; the `cause` field of the error line shows the driver error.
- **Stack logs:** `docker compose logs postgres` / `docker compose logs cognito`.

---

## History

Phase 1 (until December 2026) ran the same app in the cloud: the API on AWS Lambda (arm64 container image, Function URL), Amazon Cognito with managed login (authorization code + PKCE, refresh-token rotation), MongoDB Atlas M0, the web app on Cloudflare Pages, Terraform with remote state in S3, GitHub Actions deploying through OIDC with post-deploy e2e checks and automatic rollback, CloudWatch alarms, a budget and a flood kill switch. Phase 2 removed all of it to develop locally and move to PostgreSQL; the cloud resources were deleted. The complete cloud setup (Terraform, Dockerfile, Lambda handler, deploy workflow) is in the git history up to commit `d52e406`.

---

## AI utilization

This project was built with **Claude Code** (Claude Opus 5.5) working in the repository. The model proposed the architecture, wrote the code, tests, infrastructure and workflow, and ran every check locally. A human set the requirements and owns the review and every outward-facing action: the AI ran a `terraform apply` or `destroy`, a `git push` or a change to a cloud resource only after the human explicitly approved that specific action, and showed the plan first.

Real examples where an AI suggestion was checked and corrected during this work:

1. **Prisma 7 for MongoDB (rejected in phase 1).** The first plan used the latest Prisma. `prisma validate`, `generate` and `db push` all succeeded, which looked like support. A runtime probe showed that Prisma 7 refuses to construct a client without a driver adapter, and no MongoDB adapter exists, so phase 1 used Prisma 6.19. With PostgreSQL in phase 2, Prisma 7 with `@prisma/adapter-pg` works and is used.
2. **Database-outage handling (refined).** With MongoDB, stopping the database showed a 30 s hang and a 500, because an unreachable cluster surfaced as `P2010` after the driver's timeout. With PostgreSQL and the pg adapter, a probe showed the actual codes (`P1001` refused or unknown host, `P1000` bad credentials), which are now mapped to 503, with `connect_timeout=5` in the URL.
3. **JWKS over plain HTTP (found by the stack e2e).** After the move to cognito-local, all unit tests passed (they preload the signing keys), but the first end-to-end run against the real stack failed with 500 on every authenticated request: aws-jwt-verify's Node fetcher refuses `http:` URLs. Fixed with a small `JwksFetcher` on the global `fetch`, which also turns download failures into 503; a test now downloads the keys over HTTP. The same run also showed that the unexpected `TypeError` became a 500, not a 503.
4. **cognito-local maintenance (corrected).** A recommendation described cognito-local as long unmaintained. Checking the registry showed release 5.3.0 from May 2026; its real limits (no hosted UI, no `ResendConfirmationCode`, no password policy enforcement) were then verified one by one against the running container before the web sign-in was rewritten.
5. **Latest TypeScript (rejected).** The newest TypeScript (7.x, native compiler) was the default choice. Peer ranges showed ts-jest, typescript-eslint and Nest CLI do not support it, so TS 6.0 is used.
6. **Validation errors after moving from zod to class-validator (refined).** Switching the API to rs20-style DTO classes made the HTTP tests fail: class-validator reports every failed rule, so a numeric title returned three issues where the zod contract returned one. Fixed with `stopAtFirstError` and by ordering the decorators (they run bottom-up), which restored the one-issue-per-field contract that the web client relies on.
7. **Shared Nest library (corrected).** Moving common code into `libs/nest-common` compiled and passed the lib's own tests, but the lockfile showed two copies of `@nestjs/common`: pnpm resolved `debug`'s optional `supports-color` peer differently for the lib and for the app. With two copies, decorators and DI tokens from the lib and the app belong to different Nest instances. An override did not change the peer resolution; pinning `supports-color` once at the root did, and the lockfile now holds a single `@nestjs/common` snapshot that the lib and the app resolve to the same path.

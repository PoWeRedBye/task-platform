# CLAUDE.md

Task Platform: a small task manager. NestJS API on AWS Lambda (container image, Function URL),
MongoDB Atlas M0 through Prisma, Next.js static frontend on Cloudflare Pages. Target cost: ~€0/month.

## Stack (pinned, see package.json files)

- Node 26 (`.nvmrc`; Lambda base image `public.ecr.aws/lambda/nodejs:26`), pnpm 12 workspaces, GNU Make.
- TypeScript **6.0** — not 7.x: Nest CLI and ts-jest do not support the TS 7 native compiler yet.
- NestJS **12 is ESM-only**: `apps/api` is `"type": "module"`, imports use `.js` suffixes, Jest runs with `--experimental-vm-modules`; in ESM tests import `jest` from `@jest/globals`.
- Prisma **6.19** — not 7.x: Prisma 7 requires a driver adapter and has none for MongoDB (verified: `generate` passes, every query fails). Generator `prisma-client` → `apps/api/src/generated/prisma` (gitignored). Schema sync with `prisma db push`; no Prisma Migrate.
- zod 4 schemas in `packages/shared` are the single source of request validation (API pipe + web form).
- Next.js 16 App Router with `output: 'export'`. No server features (no route handlers, server actions, ISR, `next/image` optimisation).

## Layout

```
apps/api        NestJS API. main.ts = local HTTP server, lambda.ts = Lambda handler, create-app.ts = shared setup
apps/web        Next.js static UI (components/, hooks/, lib/api-client.ts)
packages/shared Contracts: zod schemas + DTO/error types. Keep it to things both apps use.
infrastructure/terraform  ECR, Lambda, Function URL, IAM, GitHub OIDC, logs, optional budget
.github/workflows/ci.yml  verify → terraform → docker → deploy (main only)
```

## Commands

Run `nvm use` first. Use `make` (or `gmake` if the system make is broken).

- `make install` · `make dev` (Mongo in Docker + API :3000 + web :3001)
- `make verify` — format check, lint, typecheck, tests + coverage, build, Terraform validate/test. Run before finishing any change.
- Single package: `pnpm --filter @task-platform/api test`, `... lint`, `... typecheck`
- `make docker-build` / `make docker-run` / `make lambda-invoke URL_PATH=/tasks` — Lambda image under RIE.
- `make terraform-validate` — offline (mocked provider) plan tests in `infrastructure/terraform/tests`.

## Architecture rules

- Controllers: HTTP only. `TasksService`: business logic. Persistence only via the `TasksRepository` abstract class (also the DI token); `PrismaTasksRepository` is the only Prisma user besides `PrismaService`.
- Map DB connectivity failures to `DatabaseUnavailableError` (→ 503). Mongo outages arrive as P2010 "Server selection timeout", not P1001.
- All error bodies follow `ApiErrorResponse` from shared; `AllExceptionsFilter` hides 5xx details.
- Logging: `JsonLogger` (one JSON line to stdout). Never log bodies, headers, query strings, or connection strings.
- CORS: in AWS it is set **only** on the Function URL (Terraform). `main.ts` enables it for local dev only. Never add it in `create-app.ts`/`lambda.ts` (duplicate headers break browsers).
- Lambda: the Nest app and Prisma client are created once per execution environment (`getServer()` in lambda.ts); Prisma connects lazily.

## Testing

- Backend coverage threshold 80% (statements/branches/functions/lines) enforced in `apps/api/jest.config.mjs`. Do not lower it or add exclusions to pass; only generated code and `main.ts` are excluded.
- Unit tests never need MongoDB: mock `TasksRepository` / Prisma delegates; HTTP tests use `test/fakes.ts` `InMemoryTasksRepository`.
- No `any`, no disabled tests, no broad `eslint-disable`.

## Infrastructure and safety (require explicit user approval)

- Never run `terraform apply`/`destroy`, `make terraform-apply`, `make deploy`, push images, push git, or create cloud resources without the user's explicit OK.
- `terraform plan`, `validate`, `test`, Docker builds and local containers are fine.
- Secrets: `DATABASE_URL` only via env / `TF_VAR_database_url`. Never commit `.env`, `*.tfvars`, `*.tfstate`.
- Cost: no NAT Gateway, API Gateway, ALB, EC2/RDS, provisioned concurrency, KMS CMKs or paid monitoring. Explain cost before adding any AWS resource. Keep arm64, 7-day log retention, ECR lifecycle (3 images), region eu-north-1 (account home Region).
- Terraform ignores `image_uri` drift on purpose (CI deploys images). Image tags are commit SHAs; ECR tags are immutable.
- Lambda container images must be pushed with `--provenance=false --sbom=false`.

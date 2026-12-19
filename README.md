# Task Platform

A small, production-oriented task manager: list tasks and create new ones.

- **API:** NestJS 12 on AWS Lambda (container image, Lambda Function URL), MongoDB Atlas M0 through Prisma.
- **Web:** Next.js 16 static export hosted on Cloudflare Pages.
- **Ops:** Terraform for AWS, GitHub Actions with OIDC (no stored AWS keys), structured JSON logs in CloudWatch.

The goal is a recurring cost as close to €0 as possible. That is a target, not a guarantee (see [Cost](#cost-considerations)).

---

## Contents

- [Architecture](#architecture)
- [Local development](#local-development)
- [Testing](#testing)
- [Infrastructure](#infrastructure)
- [CI/CD](#cicd)
- [Deployment](#deployment)
- [Cost considerations](#cost-considerations)
- [Assumptions and limitations](#assumptions-and-limitations)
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
    url[Lambda Function URL<br/>HTTPS + CORS]
    fn[Lambda arm64<br/>NestJS container]
    ecr[(ECR<br/>immutable SHA tags)]
    logs[(CloudWatch Logs<br/>7-day retention)]
  end
  atlas[(MongoDB Atlas M0)]
  gh[GitHub Actions]

  user -->|HTML/JS| web
  user -->|fetch /tasks, /health| url --> fn
  fn -->|Prisma over TLS| atlas
  fn --> logs
  gh -->|OIDC role: push image| ecr
  gh -->|update-function-code| fn
  ecr -.->|image pull| fn
```

### Monorepo

pnpm workspaces, no build orchestrator. GNU Make is the single entry point for common commands.

```text
apps/api/                  NestJS API
  src/main.ts              local HTTP server (dev, docker-compose)
  src/lambda.ts            Lambda handler (Function URL events)
  src/create-app.ts        shared app setup: body limit, logging, error filter
  src/tasks/               controller → service → TasksRepository (port) → PrismaTasksRepository
  src/common/              JSON logger, request logging, error filter, zod pipe
  prisma/schema.prisma     MongoDB schema (prisma db push)
  Dockerfile               multi-stage Lambda image (arm64)
apps/web/                  Next.js App Router, static export
  src/lib/api-client.ts    typed fetch client with timeouts and error mapping
  src/hooks/               useTasks, useHealth
  src/components/          TaskBoard, TaskForm, TaskList, HealthIndicator
packages/shared/           zod request schema + DTO/error types used by both apps
infrastructure/terraform/  ECR, Lambda, Function URL, IAM, GitHub OIDC, logs, budget
.github/workflows/ci.yml   verify, terraform, docker, deploy
```

### Backend

- **Layers:** controllers only handle HTTP. `TasksService` holds the business rules (list limit, creation). Persistence goes through the abstract `TasksRepository` class, which is also the DI token. Only `PrismaTasksRepository` knows about Prisma, so services and controllers are tested without a database.
- **Validation:** `createTaskSchema` (zod, in `packages/shared`) trims the title, then requires 1–200 characters. The same schema runs in the API (`ZodValidationPipe`) and in the browser form.
- **Errors:** every non-2xx response has the shape `{ statusCode, error, message, issues? }`. Unexpected errors return a generic 500 and are logged with the stack trace server-side only. When the database is unreachable, the API returns **503**.
- **Limits:** JSON bodies are capped at 10 KB (413 above that). `GET /tasks` returns newest first and is capped at `TASKS_LIST_LIMIT` (default 1000) so a large collection cannot exhaust Lambda memory.
- **Request logging:** a middleware writes one JSON line per completed request: `timestamp`, `method`, `path` (without the query string), `statusCode`, `durationMs`. It also covers 404s and body-parser errors. Bodies, headers and query strings are never logged.

| Endpoint      | Success                              | Errors                                |
| ------------- | ------------------------------------ | ------------------------------------- |
| `GET /health` | `200 {"status":"ok","uptime":12}`    | none (it does not touch the database) |
| `GET /tasks`  | `200 [{id,title,createdAt}]` or `[]` | 503 if the DB is unavailable          |
| `POST /tasks` | `201 {id,title,createdAt}`           | 400 validation or bad JSON, 413, 503  |

`uptime` is the process uptime in seconds. In Lambda, that is the age of the current execution environment, not of the deployment.

### Frontend

A static export with no Node server, so no SSR, route handlers or server actions. A single client component tree: `TaskBoard` uses `useTasks` (load, retry, optimistic prepend after create) and `useHealth` (polls `/health` every 30 s while the tab is visible). It shows loading, empty, error-with-retry, and API-health states, and the layout is responsive down to 320 px. `NEXT_PUBLIC_API_URL` is inlined at build time, and a production build fails if it is missing.

### Database access

Prisma 6.19 with the `prisma-client` generator (ESM output in `apps/api/src/generated`, gitignored). MongoDB requires a replica set for Prisma writes: Atlas is one, and locally docker-compose starts a single-node replica set. The schema is synced with `prisma db push`, which creates the `createdAt` index. Prisma Migrate is not used.

### Lambda model

`lambda.ts` builds the Nest app once per execution environment and reuses it, and with it the Prisma client and its connection pool, on warm invocations. A failed bootstrap (for example invalid config) is retried on the next invocation instead of poisoning the environment. Prisma connects lazily: a database outage turns into 503 responses rather than a failed cold start. `@codegenie/serverless-express` translates Function URL events (payload v2.0) to Express. `main.ts` is used only locally.

---

## Local development

### Prerequisites

- Node.js 26 (`nvm install && nvm use`), Corepack ≥ 0.37 (`npm i -g corepack@latest && corepack enable`). pnpm is pinned via `packageManager`.
- Docker (Desktop) for MongoDB and the Lambda image.
- GNU Make. On macOS, if `/usr/bin/make` fails with an Xcode error, use `gmake` (`brew install make`) or repair the developer tools with `sudo xcode-select --switch /Library/Developer/CommandLineTools`.
- Terraform ≥ 1.9 (only for infrastructure work), AWS CLI v2, `jq`.

### Install and run

```bash
make install   # deps, shared build, Prisma client, creates apps/api/.env and apps/web/.env.local
make db-up     # MongoDB 8 replica set on 127.0.0.1:27017
make db-push   # create indexes
make dev       # API on http://localhost:3000, web on http://localhost:3001
```

### Environment variables

API (`apps/api/.env`, see `.env.example`):

| Variable             | Default                 | Purpose                                                                                                |
| -------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`       | — (required)            | MongoDB connection string. Keep `serverSelectionTimeoutMS` below the Lambda timeout (5000 recommended) |
| `PORT`               | `3000`                  | Local server only                                                                                      |
| `CORS_ORIGINS`       | `http://localhost:3001` | Local server only; in AWS, CORS is configured on the Function URL                                      |
| `LOG_LEVEL`          | `info`                  | `debug`, `info`, `warn`, `error`                                                                       |
| `TASKS_LIST_LIMIT`   | `1000`                  | Max tasks returned by `GET /tasks`                                                                     |
| `PRISMA_LOG_QUERIES` | `false`                 | Log query durations at debug level                                                                     |

Web (`apps/web/.env.local`): `NEXT_PUBLIC_API_URL`, the API base URL without a trailing slash.

Invalid or missing API configuration fails at startup with variable names only (values are never echoed).

---

## Testing

```bash
make test            # all unit tests
make test-coverage   # with coverage; the API fails below 80 %
make lint            # ESLint (typescript-eslint strict type-checked; next/core-web-vitals for web)
make typecheck       # tsc --noEmit everywhere
make build           # production builds
make verify          # all of the above + Prettier check + Terraform validate/test
```

No test needs a database. Unit tests mock `TasksRepository` or the Prisma delegates. `apps/api/test/app.e2e.spec.ts` runs the full HTTP stack (routing, body parsing, validation, error filter, logging) with an in-memory repository. `src/lambda.spec.ts` drives the real Lambda handler with Function URL events.

Coverage at the time of writing (`make test-coverage`):

| Package | Tests | Statements | Branches | Functions | Lines  |
| ------- | ----- | ---------- | -------- | --------- | ------ |
| api     | 69    | 99.4 %     | 90.7 %   | 98.4 %    | 100 %  |
| shared  | 9     | 100 %      | 100 %    | 100 %     | 100 %  |
| web     | 19    | 94.4 %     | 79.4 %   | 93.9 %    | 96.5 % |

Excluded from API coverage: generated Prisma code and `src/main.ts` (process entrypoint, exercised by the Docker/RIE smoke test).

Lambda image locally (Runtime Interface Emulator from the AWS base image):

```bash
make docker-run                        # builds the arm64 image, starts Mongo + emulator on :9000
make lambda-invoke URL_PATH=/health
make lambda-invoke URL_PATH=/tasks
make docker-stop
```

---

## Infrastructure

All AWS resources are in `infrastructure/terraform` (region `eu-north-1`, the home Region of the AWS account; see [Assumptions](#assumptions-and-limitations)):

| Resource                           | Notes                                                                                                                                                                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ECR repository                     | Immutable tags, scan on push (basic), AES256, lifecycle: keep 3 images (current + rollback), expire untagged after 1 day. Repository policy lets only this function pull. `force_delete` so `terraform destroy` removes it with its images     |
| Lambda function                    | Image, **arm64**, 512 MB, 10 s timeout. No reserved concurrency by default (new accounts have a quota of 10, see below); set `lambda_reserved_concurrency` after a quota increase. `image_uri` changes are ignored because CI owns deployments |
| Lambda Function URL                | `NONE` auth (public browser API), CORS limited to `cors_allowed_origins`, GET/POST only. Both public invoke permissions are declared explicitly                                                                                                |
| CloudWatch log group               | `/aws/lambda/<name>`, 7-day retention, created before the function so Lambda never creates an unmanaged, never-expiring group                                                                                                                  |
| Lambda execution role              | May only write to its own log group                                                                                                                                                                                                            |
| GitHub OIDC provider + deploy role | Trust is limited to `repo:<owner/name>:environment:production`; the role may only push to this repository and update this function                                                                                                             |
| AWS Budget (optional)              | Alerts at $1, $5, $10 actual and $5 forecasted, when `budget_alert_email` is set                                                                                                                                                               |

State is **local** (`terraform.tfstate`, gitignored). It contains `DATABASE_URL` in plain text, so keep it on an encrypted disk. Move to an encrypted S3 backend before several people or pipelines run `apply`.

### Configure, validate, plan

```bash
cp infrastructure/terraform/terraform.tfvars.example infrastructure/terraform/terraform.tfvars   # edit values
export TF_VAR_database_url='mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority&serverSelectionTimeoutMS=5000'
make aws-login            # AWS_PROFILE defaults to task-platform
make terraform-init
make terraform-validate   # fmt, validate, offline plan tests (mocked provider, no credentials)
make terraform-plan       # real plan, saved to plan.tfplan, read-only
```

`make cost-check` shows the account's Lambda concurrency quota. New accounts have **10**, and AWS requires 10 unreserved executions, so a reservation fails there: that is why `lambda_reserved_concurrency` defaults to `null`, and the account quota itself caps concurrency at 10. After a quota increase, set it to e.g. 5.

### Required AWS permissions (for the human running Terraform)

Create/update/read on: ECR (repository, lifecycle and repository policy), Lambda (function, function URL, permissions, concurrency), IAM (roles, inline policies, `iam:PassRole` for the execution role, OIDC provider), CloudWatch Logs (log group, retention), Budgets (optional), and `sts:GetCallerIdentity`. An administrator-equivalent SSO permission set for this account works. A scoped policy should cover exactly those services.

### First deployment (bootstrap order)

The function cannot be created before its image exists, so the first apply is done in two steps:

```bash
# 1. ECR only
terraform -chdir=infrastructure/terraform apply -target=aws_ecr_repository.api -target=aws_ecr_lifecycle_policy.api
# 2. Push the first image tagged with the current commit
REPO=$(terraform -chdir=infrastructure/terraform output -raw ecr_repository_url)
aws ecr get-login-password | docker login --username AWS --password-stdin "${REPO%%/*}"
docker buildx build --platform linux/arm64 --provenance=false --sbom=false -f apps/api/Dockerfile -t "$REPO:$(git rev-parse HEAD)" --push .
# 3. Everything else, with image_tag = that commit SHA in terraform.tfvars
make terraform-plan && make terraform-apply
```

Then: on Atlas, create a database user with `readWrite` on the app database only, and run `DATABASE_URL=... make db-push` once against Atlas.

---

## CI/CD

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and manually.

| Job         | Runs on                                   | What it does                                                                                                                                                             |
| ----------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verify`    | every run                                 | `pnpm install --frozen-lockfile`, Prettier check, ESLint, typecheck, tests + coverage (fails under 80 %), production builds, uploads the coverage report                 |
| `terraform` | every run                                 | `fmt -check`, `init -backend=false`, `validate`, `terraform test` (offline)                                                                                              |
| `docker`    | every run                                 | Builds the arm64 Lambda image natively and smoke-tests `/health` through the RIE                                                                                         |
| `deploy`    | push to `main` only, after all three pass | OIDC → ECR login → push `:<commit-sha>` → `update-function-code` → wait → `/health` check with retries → **automatic rollback** to the previous image if the check fails |

Security properties:

- No AWS keys in GitHub. The deploy job gets a short-lived OIDC token (`id-token: write` only in that job).
- The IAM trust policy accepts only `repo:<owner>/<name>:environment:production`, so other branches, pull requests and forks cannot assume the role. Workflows use `pull_request`, never `pull_request_target`.
- Actions are pinned to commit SHAs; default `GITHUB_TOKEN` permissions are empty; checkout does not persist credentials.
- Images are tagged with the immutable commit SHA; ECR rejects tag overwrites.

### GitHub setup

1. Create an environment named **`production`** (Settings → Environments). Optionally require reviewers and restrict it to `main`.
2. Add these environment **variables** (not secrets; none of them are sensitive) from `terraform output`:
   - `AWS_DEPLOY_ROLE_ARN` = `github_deploy_role_arn`
   - `ECR_REPOSITORY` = repository name, e.g. `task-platform/api`
   - `LAMBDA_FUNCTION_NAME` = `lambda_function_name`
3. The `docker` and `deploy` jobs use `ubuntu-24.04-arm` runners. If they are not available for your repository or plan, switch to `ubuntu-24.04` and add `docker/setup-qemu-action` (slower emulated build).

---

## Deployment

**Backend:** merge to `main`; CI deploys if verification passes. Manual alternative after `make aws-login`: `make deploy` (asks for confirmation, refuses uncommitted changes). Infrastructure changes: `make terraform-plan`, review, `make terraform-apply`.

**Frontend: Cloudflare Pages** (Git integration, no workflow needed):

| Setting                | Value                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework preset       | None                                                                                                                                                                   |
| Build command          | `npm i -g corepack@latest && corepack enable && pnpm install --frozen-lockfile && pnpm --filter @task-platform/shared build && pnpm --filter @task-platform/web build` |
| Build output directory | `apps/web/out`                                                                                                                                                         |
| Root directory         | `/` (repository root)                                                                                                                                                  |
| Environment variables  | `NEXT_PUBLIC_API_URL` = Function URL without trailing slash; `NODE_VERSION` = `26`                                                                                     |

Then add the Pages URL (for example `https://task-platform.pages.dev`, plus any custom domain) to `cors_allowed_origins` and apply. Preview deployments use different origins (`<hash>.task-platform.pages.dev`), so they are blocked by CORS unless you add them explicitly. That is deliberate: Function URL CORS does not support wildcard subdomains.

---

## Cost considerations

Prices below come from the official AWS pricing pages (checked December 2026). Those pages show **US East** examples and do not give eu-north-1 figures, so read the numbers as an order of magnitude and confirm them in the [AWS Pricing Calculator](https://calculator.aws/) for eu-north-1.

| Item             | Driver                | Expected | Notes                                                                                                                                                                                        |
| ---------------- | --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lambda           | requests + GB-seconds | ~$0      | Free tier: 1M requests and 400,000 GB-s per month. Beyond that, $0.20 per 1M requests. arm64 is cheaper per GB-s than x86                                                                    |
| Function URL     | —                     | $0       | No separate charge; it replaces API Gateway                                                                                                                                                  |
| ECR storage      | GB-month of images    | cents    | $0.10/GB-month example rate. The 500 MB/month ECR free tier applies only to new ECR customers for one year. The lifecycle policy keeps 3 images; pulls to Lambda in the same region are free |
| CloudWatch Logs  | GB ingested + stored  | ~$0      | 5 GB/month free (ingestion, storage, Insights scans). One short line per request and 7-day retention                                                                                         |
| AWS Budgets      | —                     | $0       | Monitoring and notifications are free                                                                                                                                                        |
| MongoDB Atlas M0 | —                     | $0       | 512 MB storage, shared resources, limited connections and throughput, no backups/SLA                                                                                                         |
| Cloudflare Pages | builds                | $0       | Free plan limits apply (builds per month, files per site)                                                                                                                                    |

**Billing risks:**

- **The public, unauthenticated URL is the main risk.** A flood of requests costs Lambda time and log volume. The account concurrency quota (10) bounds parallelism, but not the total number of requests. Budgets alert, they do not stop spending.
- New accounts (created after 15 July 2025) are on the credit-based free plan: up to $200 credit over 6 months. Check which "always free" allowances your account has.
- Cold starts add latency and billed time. Check the current Lambda pricing page for how the INIT phase is billed. The image is kept small (about 76 MB of app layers on the AWS base image) and memory moderate to limit this.
- Nothing in the stack is always-on: no NAT Gateway, ALB, API Gateway, EC2, RDS, provisioned concurrency or KMS customer keys.
- **Spend limit.** The AWS account used here (new account experience) has a spend limit in **Settings → Billing**, which pauses projects when reached. Unlike Budgets, it is a hard cap. Keep it set to a small amount. "Activating advanced features" removes the spend limit, so do not activate them for this project.

### Learning mode: deploy, check, tear down

For a learning or demo stack, keep it running only while you use it:

```bash
make terraform-plan && make terraform-apply   # create (see First deployment for the bootstrap order)
# ... use it, show it, check `make cost-check` ...
terraform -chdir=infrastructure/terraform destroy   # removes everything, including ECR images (ecr_force_delete = true)
```

After `destroy`, nothing billable is left in AWS. The Atlas M0 cluster and Cloudflare Pages project are free and can stay. A Terraform state with no resources costs nothing.

---

## Assumptions and limitations

**Assumptions**

- Region `eu-north-1`: the AWS account uses the new account experience, where a project is limited to its home Region (`eu-west-1` from the original brief returns AccessDenied; more Regions need "advanced features", which remove the spend limit). Single environment (`prod`), one operator running Terraform from a laptop with local state.
- Low traffic, a single user group, and no authentication was required.
- Atlas M0 is acceptable for availability and durability (no backups on M0).

**Known limitations and unimplemented functionality**

- **No authentication or authorization.** Anyone with the URL can list and create tasks. No update/delete, pagination, search or multi-user ownership.
- **No rate limiting.** Function URLs have no throttling or WAF; only the concurrency quota limits parallelism. Adding AWS WAF needs CloudFront or API Gateway in front (paid).
- **MongoDB network access:** Atlas M0 does not support private endpoints or VPC peering, and Lambda outside a VPC has no fixed egress IP. A fixed IP would need a VPC + NAT Gateway (about $30+/month), which breaks the cost goal. So the realistic option is an Atlas IP access list entry of **`0.0.0.0/0`**. That means the database is reachable from the internet and protected only by credentials and TLS. Mitigations: a long random password, a database user with `readWrite` on this database only, TLS (default with `mongodb+srv`), and regular credential rotation. This is a deliberate, documented trade-off, not a solved problem. Moving to Atlas M10+ with PrivateLink, or adding a NAT Gateway, removes it at a monthly cost.
- `DATABASE_URL` is a Lambda environment variable (encrypted at rest with an AWS-managed key, visible to anyone with `lambda:GetFunctionConfiguration`) and is stored in plain text in the local Terraform state. Upgrade path: an SSM Parameter Store SecureString read at cold start.
- Terraform state is local and unlocked.
- The health endpoint is a liveness check. It does not verify database connectivity, to keep it cheap and independent of Atlas.
- Cloudflare Pages preview deployments are not allowed by CORS (see Deployment).
- The deploy job rebuilds the image instead of promoting the exact image built in the `docker` job. Builds are reproducible (pinned base image digests, frozen lockfile), but not byte-identical.

**Version decisions**

- **Prisma 6.19**, not 7.x: Prisma 7 needs a driver adapter and there is none for MongoDB. Verified locally: `generate` and `db push` work, every query fails.
- **TypeScript 6.0**, not 7.x: the TS 7 native compiler is not supported by Nest CLI or ts-jest.
- **NestJS 12** is ESM-only, so the API is an ES module and Jest runs in ESM mode.

---

## Scalability

The bottleneck at roughly 10× load is the database, not Lambda:

1. **MongoDB Atlas M0** has a small connection limit and shared throughput. Each Lambda environment keeps its own pool, so concurrency × pool size must stay below the limit. Steps: put `maxPoolSize=2..5` in the URL, raise reserved concurrency carefully, then move to a dedicated tier (M10+), which also unlocks backups and private networking.
2. **`GET /tasks` returns everything up to 1000 rows.** Add cursor pagination on `(createdAt, _id)` (the index already exists) before data grows.
3. **Lambda:** raise reserved concurrency (request a quota increase on new accounts). If cold starts matter for latency, use a smaller image or more memory. Use provisioned concurrency only with a real latency SLO (it has a recurring cost).
4. **Abuse/cost:** with real traffic, add authentication, then put CloudFront + WAF rate-based rules in front of the function URL (moderate cost).
5. **Frontend:** already on a CDN; no change needed.
6. **Operations:** move Terraform state to S3 with locking, add a staging environment, and add CloudWatch alarms on `Errors`/`Throttles` with SNS email (low cost).

---

## Observability

- **Logs:** each request produces one JSON line (`type: "request"`, method, path, status, `durationMs`, timestamp). Errors are logged with name, message, stack and cause. Lambda adds `START/END/REPORT` lines with request ID, duration, billed duration, memory and init duration. Retention is 7 days.
- **Health:** `GET /health` (used by the deploy job and the frontend indicator).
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
- **Deployment failures:** the GitHub Actions log for the `deploy` job shows the step that failed. A failed health check triggers an automatic rollback to the previous image. Check `aws lambda get-function --function-name task-platform-prod-api --query 'Configuration.[LastUpdateStatus,LastUpdateStatusReason]'`.

---

## AI utilization

This project was built with **Claude Code** (Claude Opus 5.5) working in the repository. The model proposed the architecture, wrote the code, tests, Terraform and workflow, and ran every check locally. A human set the requirements and owns the review and every cloud-affecting action: no `terraform apply`, image push or deployment was run by the AI.

Real examples where an AI suggestion was checked and corrected during this work:

1. **Prisma 7 for MongoDB (rejected).** The first plan used the latest Prisma (7.10). `prisma validate`, `generate` and `db push` all succeeded, which looked like support. A runtime probe against a local MongoDB showed that Prisma 7 refuses to construct a client without a driver adapter, and no MongoDB adapter exists. Switched to Prisma 6.19.3 and confirmed create/count against MongoDB before writing the repository.
2. **Database-outage handling (refined).** The first version mapped Prisma codes P1001/P1002/P1008/P1017 to HTTP 503. Stopping MongoDB during a live run showed the request hanging for **30 s** and returning **500**: with MongoDB, an unreachable cluster surfaces as `P2010` with a "Server selection timeout" message after the driver's default timeout. Fixed by matching that error and documenting `serverSelectionTimeoutMS=5000` (below the 10 s Lambda timeout). Re-test: 503 after 5 s, automatic recovery when Mongo returns. Both cases are now unit-tested.
3. **Latest TypeScript (rejected).** The newest TypeScript (7.x, native compiler) was the default choice. Peer ranges showed ts-jest (`<7`), typescript-eslint and Next's ESLint config (`<6.1`), and Nest CLI (`~6.0`) do not support it, so TS 6.0.3 is used.
4. **Docker image size (refined).** The first image carried about 60 MB of Prisma WASM query engines for SQL databases, which a MongoDB client never loads. They are now removed in the build stage, and the RIE smoke test confirms the image still works.
5. **Budget pricing claim (corrected).** A Terraform comment stated "the first two budgets are free". Checking the AWS Budgets pricing page showed that budget monitoring is free and the "first two" rule applies to action-enabled budgets; the comment was corrected.

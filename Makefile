# Developer and operations commands. Run `make help` for the list.
#
# Targets under "Cloud (modifies AWS)" create or change real, potentially billable
# resources and ask for confirmation. Everything else is local and free.

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

AWS_REGION  ?= eu-north-1
AWS_PROFILE ?= task-platform
TF_DIR      := infrastructure/terraform
TF_PLAN     := plan.tfplan
IMAGE       ?= task-platform-api:local
GIT_SHA     := $(shell git rev-parse HEAD 2>/dev/null || echo unknown)
TF_OUTPUT    = terraform -chdir=$(TF_DIR) output -raw
# MongoDB from docker-compose. A DATABASE_URL already in the environment wins over apps/api/.env.
LOCAL_DATABASE_URL := mongodb://localhost:27017/task-platform?replicaSet=rs0&directConnection=true&serverSelectionTimeoutMS=5000&connectTimeoutMS=5000

export AWS_REGION AWS_PROFILE

.PHONY: help
help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"} /^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} /^[a-zA-Z0-9_-]+:.*##/ {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

##@ Local development

.PHONY: install
install: ## Install dependencies, build the generated API types, generate the Prisma client
	pnpm install --frozen-lockfile
	pnpm --filter @task-platform/api-types-generator build
	pnpm --filter @task-platform/api prisma:generate
	@test -f apps/api/.env || cp apps/api/.env.example apps/api/.env
	pnpm --filter @task-platform/web exec playwright install chromium
	@test -f apps/web/.env.local || cp apps/web/.env.example apps/web/.env.local

.PHONY: db-up
db-up: ## Start local MongoDB (single-node replica set) in Docker
	docker compose up -d --wait mongo

.PHONY: db-down
db-down: ## Stop local MongoDB (data is kept in a Docker volume)
	docker compose stop mongo

.PHONY: db-push
db-push: ## Sync the Prisma schema (indexes) to DATABASE_URL from apps/api/.env
	pnpm --filter @task-platform/api db:push

.PHONY: dev
dev: ## Run API (:3000) and web (:3001) with hot reload against the Atlas database from apps/api/.env
	pnpm --filter @task-platform/api-types-generator build
	pnpm run dev

.PHONY: dev-local
dev-local: db-up ## Same as dev, but against MongoDB in Docker (offline work; overrides DATABASE_URL)
	pnpm --filter @task-platform/api-types-generator build
	DATABASE_URL='$(LOCAL_DATABASE_URL)' pnpm run dev

.PHONY: db-push-local
db-push-local: db-up ## Sync the Prisma schema to the local Docker MongoDB
	DATABASE_URL='$(LOCAL_DATABASE_URL)' pnpm --filter @task-platform/api db:push

##@ API contract

.PHONY: api-types
api-types: ## Regenerate OpenAPI + client types in libs/api-types-generator after changing API DTOs/controllers
	pnpm --filter @task-platform/api-types-generator generate
	pnpm --filter @task-platform/api-types-generator build

.PHONY: api-types-check
api-types-check: ## Fail if the committed API types are out of date with the API code
	pnpm --filter @task-platform/api-types-generator generate
	git diff --exit-code -- libs/api-types-generator/openapi libs/api-types-generator/src

##@ GitHub repository (modifies remote settings)

GITHUB_REPO ?= PoWeRedBye/task-platform

.PHONY: github-protect
github-protect: ## Apply main-branch ruleset, Actions and environment settings to GITHUB_REPO (needs owner login in gh)
	@read -r -p "Apply access-control settings to github.com/$(GITHUB_REPO)? Type 'apply': " answer; [ "$$answer" = apply ]
	infrastructure/github/apply.sh $(GITHUB_REPO)

.PHONY: github-verify
github-verify: ## Read-only report of GITHUB_REPO's protection settings
	infrastructure/github/verify.sh $(GITHUB_REPO)

##@ Quality

.PHONY: lint
lint: ## Run ESLint in all packages
	pnpm run lint

.PHONY: unused
unused: ## Find unused files, exports and dependencies (knip)
	pnpm run unused

.PHONY: typecheck
typecheck: ## Type-check all packages
	pnpm run typecheck

.PHONY: test
test: ## Run unit tests (no database needed)
	pnpm run test

.PHONY: test-coverage
test-coverage: ## Run tests with coverage (API fails below 80%)
	pnpm run test:coverage

.PHONY: e2e-web
e2e-web: ## Browser tests (Playwright): production web build with its CSP against a fake API and Cognito
	pnpm --filter @task-platform/web e2e

.PHONY: e2e-web-live
e2e-web-live: ## Browser check of the deployed site as the e2e user (needs aws-login, E2E_USERNAME, E2E_PASSWORD; E2E_RUN_ID optional)
	apps/web/scripts/e2e-live-browser.sh

.PHONY: format
format: ## Format all files with Prettier
	pnpm run format

.PHONY: build
build: ## Build all packages (web uses NEXT_PUBLIC_API_URL from apps/web/.env.local)
	pnpm run build

.PHONY: verify
verify: ## Run every local quality gate: format, lint, types, tests+coverage, build, Terraform
	pnpm run format:check
	$(MAKE) lint unused typecheck test-coverage build e2e-web terraform-validate

##@ Docker / Lambda runtime (local)

.PHONY: docker-build
docker-build: ## Build the Lambda container image (linux/arm64)
	docker buildx build --platform linux/arm64 --provenance=false --sbom=false \
		-f apps/api/Dockerfile -t $(IMAGE) --load .

.PHONY: docker-run
docker-run: docker-build db-up ## Run the image under the Lambda Runtime Interface Emulator on :9000
	docker compose --profile lambda up -d --no-build api-lambda
	@echo "Invoke with: make lambda-invoke URL_PATH=/health"

.PHONY: lambda-invoke
lambda-invoke: ## Send a GET Function URL event to the local emulator, e.g. make lambda-invoke URL_PATH=/tasks
	@path="$${URL_PATH:-/health}"; \
	event=$$(jq -nc --arg p "$$path" '{version:"2.0",rawPath:$$p,rawQueryString:"",headers:{host:"localhost"},requestContext:{http:{method:"GET",path:$$p,sourceIp:"127.0.0.1"},requestId:"local",stage:"$$default"},isBase64Encoded:false}'); \
	curl -sS -XPOST localhost:9000/2015-03-31/functions/function/invocations -d "$$event" | jq .

.PHONY: docker-stop
docker-stop: ## Stop the local Lambda emulator container
	docker compose --profile lambda stop api-lambda

##@ Infrastructure (read-only)

.PHONY: terraform-init
terraform-init: ## Initialise Terraform (state in S3)
	terraform -chdir=$(TF_DIR) init -input=false

.PHONY: terraform-validate
terraform-validate: ## Check formatting, validate, and run offline plan tests (no AWS access)
	terraform -chdir=$(TF_DIR) fmt -check -recursive
	terraform -chdir=$(TF_DIR) init -backend=false -input=false -lockfile=readonly >/dev/null
	terraform -chdir=$(TF_DIR) validate
	terraform -chdir=$(TF_DIR) test
	terraform -chdir=infrastructure/bootstrap fmt -check
	terraform -chdir=infrastructure/bootstrap init -backend=false -input=false -lockfile=readonly >/dev/null
	terraform -chdir=infrastructure/bootstrap validate

.PHONY: terraform-plan
terraform-plan: ## Plan against the real account (needs aws-login, terraform.tfvars, TF_VAR_database_url)
	@test -n "$${TF_VAR_database_url:-}" || { echo "Set TF_VAR_database_url (MongoDB Atlas connection string; ephemeral, never stored)"; exit 1; }
	terraform -chdir=$(TF_DIR) plan -input=false -out=$(TF_PLAN)

.PHONY: e2e-live
e2e-live: ## End-to-end check of the deployed API as both e2e users (AWS_PROFILE; E2E_USERNAME, E2E_PASSWORD, E2E_OTHER_USERNAME, E2E_OTHER_PASSWORD in apps/api/.env)
	@set -a; . apps/api/.env; set +a; \
	AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=eu-north-1 apps/api/scripts/e2e-live.sh

.PHONY: e2e-live-cleanup
e2e-live-cleanup: ## Delete the tasks of one e2e run, e.g. a failed CI run: make e2e-live-cleanup E2E_RUN_ID=<run id>-<attempt>
	@test -n "$(E2E_RUN_ID)" || { echo "E2E_RUN_ID is required (CI: <GitHub run id>-<attempt>)"; exit 2; }
	@set -a; . apps/api/.env; set +a; \
	E2E_RUN_ID=$(E2E_RUN_ID) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=eu-north-1 apps/api/scripts/e2e-live.sh --cleanup

.PHONY: api-status
api-status: ## Show whether the flood kill switch has switched the API off (reserved concurrency 0)
	@fn=$$($(TF_OUTPUT) lambda_function_name); \
	c=$$(aws lambda get-function-concurrency --function-name "$$fn" --query ReservedConcurrentExecutions --output text); \
	if [ "$$c" = 0 ]; then echo "$$fn is SWITCHED OFF by the kill switch (make api-enable)"; else echo "$$fn is on (reserved concurrency: $$c)"; fi

.PHONY: aws-login
aws-login: ## Log in to AWS through the console sign-in (aws login; temporary credentials) using AWS_PROFILE
	aws login --profile $(AWS_PROFILE)
	aws sts get-caller-identity --profile $(AWS_PROFILE)

.PHONY: cost-check
cost-check: ## Show cost-relevant settings and usage (free, read-only API calls)
	@echo "== Lambda account concurrency (a reservation needs a quota above 10)"
	@aws lambda get-account-settings --query 'AccountLimit.{Concurrent:ConcurrentExecutions,Unreserved:UnreservedConcurrentExecutions}' --output table
	@fn=$$($(TF_OUTPUT) lambda_function_name 2>/dev/null) || { echo "No Terraform outputs yet: nothing deployed."; exit 0; }; \
	repo=$$($(TF_OUTPUT) ecr_repository_url | cut -d/ -f2-); \
	echo "== Lambda $$fn"; \
	aws lambda get-function-configuration --function-name "$$fn" --query '{Memory:MemorySize,Timeout:Timeout,Arch:Architectures[0]}' --output table; \
	aws lambda get-function-concurrency --function-name "$$fn" --output table; \
	echo "== ECR $$repo (storage is billed per GB-month)"; \
	aws ecr describe-images --repository-name "$$repo" --query 'length(imageDetails)' --output text | xargs echo "images:"; \
	aws ecr describe-images --repository-name "$$repo" --query 'sum(imageDetails[].imageSizeInBytes)' --output text | awk '{printf "total compressed size: %.1f MB\n", $$1/1048576}'; \
	echo "== CloudWatch log group"; \
	aws logs describe-log-groups --log-group-name-prefix "$$($(TF_OUTPUT) log_group_name)" --query 'logGroups[].{Retention:retentionInDays,StoredBytes:storedBytes}' --output table; \
	echo "== Budgets"; \
	aws budgets describe-budgets --account-id "$$(aws sts get-caller-identity --query Account --output text)" --query 'Budgets[].{Name:BudgetName,Limit:BudgetLimit.Amount,Actual:CalculatedSpend.ActualSpend.Amount}' --output table 2>/dev/null || echo "no budgets"

##@ Cloud (modifies AWS)

.PHONY: terraform-apply
terraform-apply: ## Apply the reviewed plan from terraform-plan (creates/changes billable AWS resources)
	@test -f $(TF_DIR)/$(TF_PLAN) || { echo "Run make terraform-plan first and review it."; exit 1; }
	@read -r -p "Apply $(TF_PLAN) to AWS account $$(aws sts get-caller-identity --query Account --output text)? Type 'apply': " answer; [ "$$answer" = apply ]
	terraform -chdir=$(TF_DIR) apply -input=false $(TF_PLAN)

.PHONY: api-enable
api-enable: ## Switch the API back on after the flood kill switch (removes the reserved concurrency of 0)
	@fn=$$($(TF_OUTPUT) lambda_function_name); \
	read -r -p "Switch $$fn back on? Check the request logs for the flood first. Type 'enable': " answer; \
	[ "$$answer" = enable ] && aws lambda delete-function-concurrency --function-name "$$fn" && echo "$$fn is on again"

.PHONY: deploy
deploy: ## Build, push and deploy the API image for the current commit (normally done by CI; no e2e check or rollback)
	@test -z "$$(git status --porcelain)" || { echo "Commit or remove local changes first (untracked files too): the image is tagged with the commit SHA."; exit 1; }
	@read -r -p "Push image $(GIT_SHA) and update the production Lambda? Type 'deploy': " answer; [ "$$answer" = deploy ]
	repo_url=$$($(TF_OUTPUT) ecr_repository_url); fn=$$($(TF_OUTPUT) lambda_function_name); url=$$($(TF_OUTPUT) function_url); \
	aws ecr get-login-password | docker login --username AWS --password-stdin "$${repo_url%%/*}"; \
	docker buildx build --platform linux/arm64 --provenance=false --sbom=false -f apps/api/Dockerfile -t "$$repo_url:$(GIT_SHA)" --push .; \
	aws lambda update-function-code --function-name "$$fn" --image-uri "$$repo_url:$(GIT_SHA)" > /dev/null; \
	aws lambda wait function-updated-v2 --function-name "$$fn"; \
	curl -sf --retry 5 --retry-all-errors --retry-delay 3 "$${url%/}/health" && echo

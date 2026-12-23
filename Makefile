# Developer commands. Run `make help` for the list.
#
# Everything runs locally: Postgres and cognito-local (the Cognito emulator) in Docker, the API and
# the web app with Node. Only the GitHub targets change something remote and ask first.

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

.PHONY: help
help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"} /^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} /^[a-zA-Z0-9_-]+:.*##/ {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

##@ Local development

.PHONY: install
install: ## Install dependencies, build the generated API types, generate the Prisma client, create the env files
	pnpm install --frozen-lockfile
	pnpm --filter @task-platform/api-types-generator build
	pnpm --filter @task-platform/api prisma:generate
	@test -f apps/api/.env || cp apps/api/.env.example apps/api/.env
	pnpm --filter @task-platform/web exec playwright install chromium
	@test -f apps/web/.env.local || cp apps/web/.env.example apps/web/.env.local

.PHONY: up
up: ## Start Postgres (:5432) and cognito-local (:9229) in Docker and apply the database migrations
	docker compose up -d --wait
	pnpm --filter @task-platform/api db:deploy

.PHONY: down
down: ## Stop the local stack (data stays in Docker volumes)
	docker compose stop

.PHONY: reset
reset: ## Delete all local data (tasks and users) and start the stack fresh
	@read -r -p "Delete all local tasks and users (Docker volumes)? Type 'reset': " answer; [ "$$answer" = reset ]
	docker compose down -v
	$(MAKE) up

.PHONY: dev
dev: up ## Start the stack, then the API (:3000) and web (:3001) with hot reload
	pnpm --filter @task-platform/api-types-generator build
	pnpm run dev

.PHONY: db-migrate
db-migrate: ## Create and apply a migration after changing prisma/schema.prisma: make db-migrate NAME=<name>
	@test -n "$(NAME)" || { echo "NAME is required, e.g. make db-migrate NAME=add_task_description"; exit 2; }
	pnpm --filter @task-platform/api db:migrate --name $(NAME)

.PHONY: auth-codes
auth-codes: ## Show the sign-up confirmation codes cognito-local "emailed" (it prints them instead)
	@docker compose logs --no-log-prefix cognito | grep -E -B2 -A8 'Confirmation Code Delivery' || echo "No codes yet: create an account first."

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
e2e-web: ## Browser tests (Playwright): production web build with its CSP against a fake API and user pool
	pnpm --filter @task-platform/web e2e

.PHONY: e2e-stack
e2e-stack: ## End-to-end check of the running local API (make dev) as two cognito-local users; cleans up after itself
	apps/api/scripts/e2e-stack.sh

.PHONY: e2e-stack-cleanup
e2e-stack-cleanup: ## Delete the tasks of one e2e run, e.g. an interrupted one: make e2e-stack-cleanup E2E_RUN_ID=<id>
	@test -n "$(E2E_RUN_ID)" || { echo "E2E_RUN_ID is required"; exit 2; }
	E2E_RUN_ID=$(E2E_RUN_ID) apps/api/scripts/e2e-stack.sh --cleanup

.PHONY: format
format: ## Format all files with Prettier
	pnpm run format

.PHONY: build
build: ## Build all packages (web uses NEXT_PUBLIC_API_URL from apps/web/.env.local)
	pnpm run build

.PHONY: verify
verify: ## Run every quality gate: format, lint, unused code, types, tests+coverage, build, browser tests
	pnpm run format:check
	$(MAKE) lint unused typecheck test-coverage build e2e-web


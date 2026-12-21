variable "aws_region" {
  description = "AWS region for all resources."
  type        = string
  default     = "eu-north-1"
}

variable "project_name" {
  description = "Prefix for resource names."
  type        = string
  default     = "task-platform"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,30}$", var.project_name))
    error_message = "project_name must be 3-31 lowercase letters, digits or hyphens."
  }
}

variable "environment" {
  description = "Environment name, used in resource names and tags."
  type        = string
  default     = "prod"
}

variable "image_tag" {
  description = "Image tag (git commit SHA) to create the function with. After creation, CI updates the image and Terraform ignores drift on it."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]{1,128}$", var.image_tag)) && var.image_tag != "latest"
    error_message = "image_tag must be an immutable tag such as a commit SHA, not \"latest\"."
  }
}

variable "database_url" {
  description = <<-EOT
    MongoDB Atlas connection string for the SSM SecureString parameter. Pass it via
    TF_VAR_database_url to every plan and apply (the provider requires the write-only value in
    each run). Ephemeral and write-only: it is stored in neither the plan nor the state, and SSM
    is only written when database_url_version changes. Never commit it.
  EOT
  type        = string
  ephemeral   = true

  validation {
    condition     = can(regex("^mongodb(\\+srv)?://", var.database_url))
    error_message = "database_url must be a mongodb:// or mongodb+srv:// connection string."
  }
}

variable "database_url_version" {
  description = "Bump to write a new database_url into SSM (write-only values are only sent when this changes)."
  type        = number
  default     = 1
}

variable "cors_allowed_origins" {
  description = "Browser origins allowed to call the API (e.g. the Cloudflare Pages URL)."
  type        = list(string)

  validation {
    condition     = length(var.cors_allowed_origins) > 0 && alltrue([for o in var.cors_allowed_origins : can(regex("^https?://[^/*]+$", o))])
    error_message = "cors_allowed_origins must be explicit origins like https://example.pages.dev (no paths, no wildcards)."
  }
}

variable "lambda_memory_mb" {
  description = "Lambda memory (MB). CPU scales with memory: 1024 MB roughly halves the cold start compared with 512 MB (measured ~0.9 s -> ~0.3 s locally). Requests take milliseconds, so this stays far inside the 400,000 GB-s monthly free tier."
  type        = number
  default     = 1024
}

variable "lambda_timeout_seconds" {
  description = "Lambda timeout. Must exceed the MongoDB serverSelectionTimeoutMS in DATABASE_URL."
  type        = number
  default     = 10
}

variable "lambda_reserved_concurrency" {
  description = <<-EOT
    Optional hard cap on concurrent executions (bounds cost and Atlas M0 connections if
    the public URL is abused). Default null = no reservation, because AWS requires 10
    unreserved executions and new accounts have a total quota of 10, so any reservation
    fails there. The account quota itself then caps concurrency at 10. After a quota
    increase, set e.g. 5.
  EOT
  type        = number
  default     = null
  nullable    = true
}

variable "log_retention_days" {
  description = "CloudWatch log retention for the function."
  type        = number
  default     = 7
}

variable "ecr_images_to_keep" {
  description = "Number of most recent images kept in ECR. ECR storage is the only regular cost of this stack, so keep it small (previous image is kept for rollback)."
  type        = number
  default     = 3
}

variable "github_repository" {
  description = "GitHub repository allowed to deploy, as owner/name."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "github_repository must look like owner/name."
  }
}

variable "github_oidc_subject_prefix" {
  description = <<-EOT
    Repository part of the GitHub OIDC `sub` claim. GitHub repositories created since 2026 use the
    immutable format `repo:<owner>@<owner_id>/<repo>@<repo_id>` (it survives renames and cannot be
    claimed by a re-created repository with the same name). Read it with
    `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix`.
    null = legacy format `repo:<github_repository>`.
  EOT
  type        = string
  default     = null

  validation {
    condition     = var.github_oidc_subject_prefix == null || can(regex("^repo:[^*?]+$", var.github_oidc_subject_prefix))
    error_message = "github_oidc_subject_prefix must start with repo: and contain no wildcards."
  }
}

variable "github_deploy_environment" {
  description = "GitHub Actions environment the deploy job runs in. Only jobs in this environment can assume the deploy role."
  type        = string
  default     = "production"
}

variable "create_github_oidc_provider" {
  description = "Create the GitHub OIDC identity provider. Set false if the account already has one (only one per URL is allowed)."
  type        = bool
  default     = true
}

variable "budget_alert_email" {
  description = "Email for the AWS Budget ($1/$5/$10, usage before credits) and the CloudWatch alarms (invocation spike, function errors). Empty disables all of them. They notify; they do not cap spend."
  type        = string
  default     = ""
}

variable "ecr_force_delete" {
  description = "Let `terraform destroy` delete the ECR repository even if it still holds images. true suits learning/demo stacks that are torn down completely; set false for long-lived environments."
  type        = bool
  default     = true
}

variable "cognito_domain_prefix" {
  description = "Prefix of the Cognito managed login domain (<prefix>.auth.<region>.amazoncognito.com). Must be unique in the region and must not contain aws, amazon or cognito. null = <project>-<environment>-auth."
  type        = string
  default     = null

  validation {
    condition     = var.cognito_domain_prefix == null || can(regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$", var.cognito_domain_prefix))
    error_message = "cognito_domain_prefix must be lowercase letters, digits and hyphens (max 63)."
  }
}

variable "auth_extra_origins" {
  description = "Origins besides cors_allowed_origins that Cognito may redirect to after sign-in/sign-out (local dev). Their /auth/callback/ and / paths are registered."
  type        = list(string)
  default     = ["http://localhost:3001"]
}

variable "cognito_deletion_protection" {
  description = "Protect the user pool (and with it every user account) from deletion. Set it to false and apply before a deliberate `terraform destroy`."
  type        = bool
  default     = true
}

variable "google_client_id" {
  description = "Google OAuth client id for 'Sign in with Google'. Empty disables the Google provider."
  type        = string
  default     = ""
}

variable "google_client_secret" {
  description = "Google OAuth client secret. Required when google_client_id is set; pass via TF_VAR_google_client_secret."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.google_client_id == "" || var.google_client_secret != ""
    error_message = "google_client_secret is required when google_client_id is set."
  }
}

variable "kill_switch_invocations_per_5min" {
  description = <<-EOT
    API invocations in 5 minutes above which the kill switch sets the function's reserved
    concurrency to 0 (the API stops until `make api-enable`). Observed peak so far: 43 (CI e2e
    plus manual checks); one active user makes about 10-20 (health polling every 30 s plus
    actions). Raise it when real traffic grows.
  EOT
  type        = number
  default     = 3000

  validation {
    condition     = var.kill_switch_invocations_per_5min >= 100
    error_message = "kill_switch_invocations_per_5min below 100 would switch the API off during normal use."
  }
}

variable "alarm_invocations_per_hour" {
  description = "Lambda invocations per hour above which the flood alarm emails (normal use is far below this)."
  type        = number
  default     = 1000
}

variable "alarm_p95_duration_ms" {
  description = "p95 Lambda duration in milliseconds above which the latency alarm emails, when it lasts 15 minutes (warm requests take well under 500 ms)."
  type        = number
  default     = 2000

  validation {
    condition     = var.alarm_p95_duration_ms > 0 && var.alarm_p95_duration_ms < 10000
    error_message = "alarm_p95_duration_ms must be between 0 and the 10 s function timeout."
  }
}

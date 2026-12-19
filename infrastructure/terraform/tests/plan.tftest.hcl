# Offline plan tests: run with `terraform test` (no AWS credentials needed).
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_partition" {
    defaults = { partition = "aws" }
  }
  mock_resource "aws_ecr_repository" {
    override_during = plan
    defaults = {
      arn            = "arn:aws:ecr:eu-west-1:123456789012:repository/task-platform/api"
      repository_url = "123456789012.dkr.ecr.eu-west-1.amazonaws.com/task-platform/api"
    }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
}

variables {
  image_tag            = "0123456789abcdef0123456789abcdef01234567"
  database_url         = "mongodb+srv://user:pass@cluster0.example.mongodb.net/tasks"
  cors_allowed_origins = ["https://task-platform.pages.dev"]
  github_repository    = "example-org/task-platform"
}

run "defaults_are_low_cost_and_locked_down" {
  command = plan

  assert {
    condition     = aws_lambda_function.api.architectures == tolist(["arm64"])
    error_message = "Lambda must run on arm64 (cheaper)."
  }
  assert {
    condition     = aws_lambda_function.api.reserved_concurrent_executions == 5
    error_message = "Reserved concurrency should cap the function by default."
  }
  assert {
    condition     = aws_lambda_function.api.image_uri == "${aws_ecr_repository.api.repository_url}:${var.image_tag}"
    error_message = "Function must be created from the commit-SHA tagged image."
  }
  assert {
    condition     = aws_ecr_repository.api.image_tag_mutability == "IMMUTABLE"
    error_message = "Image tags must be immutable."
  }
  assert {
    condition     = aws_cloudwatch_log_group.api.retention_in_days == 7
    error_message = "Log retention must be short to limit storage cost."
  }
  assert {
    condition     = aws_lambda_function_url.api.cors[0].allow_origins == toset(["https://task-platform.pages.dev"])
    error_message = "CORS must only allow the configured frontend origin."
  }
  assert {
    condition     = length(aws_budgets_budget.monthly) == 0
    error_message = "Budget is only created when an alert email is given."
  }
  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 1
    error_message = "OIDC provider is created by default."
  }
}

run "optional_resources_can_be_toggled" {
  command = plan

  variables {
    budget_alert_email          = "alerts@example.com"
    create_github_oidc_provider = false
    lambda_reserved_concurrency = null
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 1
    error_message = "Budget should be created when an email is set."
  }
  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 0
    error_message = "Existing OIDC provider should be reused."
  }
  assert {
    # The real provider turns an unset value into -1 (unreserved); the mock leaves it null.
    condition     = try(aws_lambda_function.api.reserved_concurrent_executions, null) == null || aws_lambda_function.api.reserved_concurrent_executions == -1
    error_message = "No reservation when concurrency is null (accounts with a quota of 10)."
  }
}

run "rejects_mutable_latest_tag" {
  command = plan
  variables {
    image_tag = "latest"
  }
  expect_failures = [var.image_tag]
}

run "rejects_wildcard_cors_origin" {
  command = plan
  variables {
    cors_allowed_origins = ["*"]
  }
  expect_failures = [var.cors_allowed_origins]
}

run "rejects_non_mongodb_url" {
  command = plan
  variables {
    database_url = "postgres://localhost/db"
  }
  expect_failures = [var.database_url]
}

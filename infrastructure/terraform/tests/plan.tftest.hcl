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
      arn            = "arn:aws:ecr:eu-north-1:123456789012:repository/task-platform/api"
      repository_url = "123456789012.dkr.ecr.eu-north-1.amazonaws.com/task-platform/api"
    }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
}

# `terraform test` also reads a local terraform.tfvars, so every variable that file may set is
# pinned here (to its default where the value matters) to keep the tests hermetic.
variables {
  aws_region                  = "eu-north-1"
  project_name                = "task-platform"
  environment                 = "prod"
  lambda_reserved_concurrency = null
  ecr_images_to_keep          = 3
  ecr_force_delete            = true
  budget_alert_email          = ""
  alarm_invocations_per_hour  = 1000
  create_github_oidc_provider = true
  github_oidc_subject_prefix  = null
  cognito_domain_prefix       = null
  auth_extra_origins          = ["http://localhost:3001"]
  cognito_deletion_protection = true
  alarm_p95_duration_ms       = 2000
  google_client_id            = ""
  google_client_secret        = ""
  image_tag                   = "0123456789abcdef0123456789abcdef01234567"
  database_url                = "mongodb+srv://user:pass@cluster0.example.mongodb.net/tasks"
  cors_allowed_origins        = ["https://task-platform.pages.dev"]
  github_repository           = "example-org/task-platform"
}

run "defaults_are_low_cost_and_locked_down" {
  command = plan

  assert {
    condition     = aws_cloudwatch_metric_alarm.kill_switch.period == 300 && aws_cloudwatch_metric_alarm.kill_switch.threshold == 3000
    error_message = "The kill switch counts invocations per 5 minutes, threshold 3000 by default."
  }
  assert {
    condition     = jsondecode(aws_sfn_state_machine.kill_switch.definition).States.SwitchOff.Parameters == { FunctionName = "task-platform-prod-api", ReservedConcurrentExecutions = 0 }
    error_message = "The kill switch sets the API's reserved concurrency to 0."
  }
  assert {
    condition = jsondecode(aws_cloudwatch_event_rule.kill_switch.event_pattern).detail == {
      alarmName = ["task-platform-prod-api-kill-switch"]
      state     = { value = ["ALARM"] }
    }
    error_message = "Only this alarm going into ALARM switches the API off; nothing switches it back on automatically."
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.kill_switch.alarm_actions) == 0
    error_message = "Without an alert email there is nobody to notify, but the switch still works."
  }

  assert {
    condition     = !contains(keys(aws_lambda_function.api.environment[0].variables), "DATABASE_URL")
    error_message = "The connection string must not be in the Lambda configuration."
  }
  assert {
    condition     = aws_lambda_function.api.environment[0].variables.DATABASE_URL_PARAMETER == "/task-platform/prod/database-url"
    error_message = "The function gets only the name of the SSM parameter."
  }
  assert {
    condition     = aws_ssm_parameter.database_url.type == "SecureString" && aws_ssm_parameter.database_url.tier == "Standard"
    error_message = "The connection string is a standard-tier (free) SecureString."
  }

  assert {
    condition     = aws_lambda_function.api.architectures == tolist(["arm64"])
    error_message = "Lambda must run on arm64 (cheaper)."
  }
  assert {
    condition     = try(aws_lambda_function.api.reserved_concurrent_executions, null) == null || aws_lambda_function.api.reserved_concurrent_executions == -1
    error_message = "No reservation by default: new accounts have a concurrency quota of 10."
  }
  assert {
    condition     = aws_ecr_repository.api.force_delete == true
    error_message = "Learning stacks must be destroyable together with their images."
  }
  assert {
    condition     = jsondecode(aws_ecr_lifecycle_policy.api.policy).rules[1].selection.countNumber == 3
    error_message = "Only the last 3 images are kept to limit ECR storage cost."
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
    condition     = aws_lambda_function_url.api.cors[0].allow_methods == toset(["GET", "POST", "DELETE"])
    error_message = "CORS must allow exactly the methods the API serves."
  }
  assert {
    condition     = aws_lambda_function_url.api.cors[0].allow_origins == toset(["https://task-platform.pages.dev"])
    error_message = "CORS must only allow the configured frontend origin."
  }
  assert {
    condition     = length(aws_sns_topic.alarms) == 0 && length(aws_cloudwatch_metric_alarm.invocations_spike) == 0 && length(aws_cloudwatch_metric_alarm.throttles) == 0 && length(aws_cloudwatch_metric_alarm.latency) == 0
    error_message = "No alarms without an alert email."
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
    lambda_reserved_concurrency = 5
    ecr_force_delete            = false
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 1
    error_message = "Budget should be created when an email is set."
  }
  assert {
    condition     = one(aws_budgets_budget.monthly[0].cost_types).include_credit == false
    error_message = "The budget must count usage before credits, or the free plan hides all spending."
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.invocations_spike) == 1 && length(aws_cloudwatch_metric_alarm.function_errors) == 1
    error_message = "Both alarms should be created when an email is set."
  }
  assert {
    condition     = aws_cloudwatch_metric_alarm.throttles[0].metric_name == "Throttles" && aws_cloudwatch_metric_alarm.throttles[0].threshold == 0
    error_message = "Any throttled request emails."
  }
  assert {
    condition     = aws_cloudwatch_metric_alarm.latency[0].extended_statistic == "p95" && aws_cloudwatch_metric_alarm.latency[0].threshold == 2000 && aws_cloudwatch_metric_alarm.latency[0].evaluation_periods == 3 && aws_cloudwatch_metric_alarm.latency[0].datapoints_to_alarm == 3
    error_message = "The latency alarm emails on p95 above 2000 ms for 15 minutes."
  }
  assert {
    condition     = aws_sns_topic_subscription.alarms_email[0].endpoint == "alerts@example.com" && aws_cloudwatch_metric_alarm.invocations_spike[0].threshold == 1000
    error_message = "Alarms email the alert address; the flood threshold defaults to 1000 per hour."
  }
  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 0
    error_message = "Existing OIDC provider should be reused."
  }
  assert {
    condition     = aws_lambda_function.api.reserved_concurrent_executions == 5
    error_message = "Concurrency can be capped after a quota increase."
  }
  assert {
    condition     = aws_ecr_repository.api.force_delete == false
    error_message = "Long-lived stacks can keep their images on destroy."
  }
}

run "rejects_a_kill_switch_threshold_that_trips_in_normal_use" {
  command = plan
  variables {
    kill_switch_invocations_per_5min = 50
  }
  expect_failures = [var.kill_switch_invocations_per_5min]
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

run "oidc_subject_defaults_to_legacy_format" {
  command = plan

  assert {
    condition     = local.github_oidc_subject_prefix == "repo:example-org/task-platform"
    error_message = "Without an override the trust policy uses repo:<owner>/<name>."
  }
}

run "oidc_subject_accepts_immutable_format" {
  command = plan

  variables {
    github_oidc_subject_prefix = "repo:example-org@123/task-platform@456"
  }

  assert {
    condition     = local.github_oidc_subject_prefix == "repo:example-org@123/task-platform@456"
    error_message = "The immutable GitHub subject format is used when set."
  }
}

run "oidc_subject_rejects_wildcards" {
  command = plan

  variables {
    github_oidc_subject_prefix = "repo:example-org/*"
  }

  expect_failures = [var.github_oidc_subject_prefix]
}

run "cognito_defaults_are_free_tier_and_public_client" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool.users.user_pool_tier == "ESSENTIALS"
    error_message = "Essentials has a 10,000 MAU free tier; Plus has none."
  }
  assert {
    condition     = aws_cognito_user_pool.users.deletion_protection == "ACTIVE"
    error_message = "The user pool holds every account: it is protected from deletion by default."
  }
  assert {
    condition     = aws_cognito_user_pool.users.admin_create_user_config[0].allow_admin_create_user_only == false
    error_message = "Users must be able to sign up themselves."
  }
  assert {
    condition     = aws_cognito_user_pool_client.web.generate_secret == false
    error_message = "A static web app cannot keep a client secret: the client must be public (PKCE)."
  }
  assert {
    condition     = !contains(aws_cognito_user_pool_client.web.explicit_auth_flows, "ALLOW_USER_PASSWORD_AUTH")
    error_message = "Passwords must never be sent to Cognito APIs from the browser (only managed login or IAM admin auth)."
  }
  assert {
    condition     = tolist(aws_cognito_user_pool_client.web.allowed_oauth_flows) == tolist(["code"])
    error_message = "Only the authorization code flow is allowed (no implicit flow)."
  }
  assert {
    condition = toset(aws_cognito_user_pool_client.web.callback_urls) == toset([
      "https://task-platform.pages.dev/auth/callback/",
      "http://localhost:3001/auth/callback/",
    ])
    error_message = "Callbacks are the site and local dev only."
  }
  assert {
    condition     = length(aws_cognito_identity_provider.google) == 0 && tolist(aws_cognito_user_pool_client.web.supported_identity_providers) == tolist(["COGNITO"])
    error_message = "Google sign-in is off until a Google client id is configured."
  }
  assert {
    condition     = aws_cognito_user_pool_domain.auth.domain == "task-platform-prod-auth"
    error_message = "Default managed login domain prefix is <project>-<environment>-auth."
  }
  assert {
    condition     = contains(aws_lambda_function_url.api.cors[0].allow_headers, "authorization")
    error_message = "Browsers must be allowed to send the Authorization header to the API."
  }
  assert {
    condition     = contains(aws_lambda_function_url.api.cors[0].expose_headers, "x-request-id")
    error_message = "The web app must be able to read x-request-id to show it with errors."
  }
}

run "google_sign_in_can_be_enabled" {
  command = plan

  variables {
    google_client_id     = "123-abc.apps.googleusercontent.com"
    google_client_secret = "test-secret"
  }

  assert {
    condition     = length(aws_cognito_identity_provider.google) == 1
    error_message = "Google identity provider is created when a client id is set."
  }
  assert {
    condition     = toset(aws_cognito_user_pool_client.web.supported_identity_providers) == toset(["COGNITO", "Google"])
    error_message = "The web client offers Google next to email sign-in."
  }
}

run "google_requires_a_secret" {
  command = plan

  variables {
    google_client_id = "123-abc.apps.googleusercontent.com"
  }

  expect_failures = [var.google_client_secret]
}


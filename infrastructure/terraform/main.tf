data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}

locals {
  name           = "${var.project_name}-${var.environment}-api"
  account_id     = data.aws_caller_identity.current.account_id
  log_group_name = "/aws/lambda/${local.name}"
  function_arn   = "arn:${data.aws_partition.current.partition}:lambda:${var.aws_region}:${local.account_id}:function:${local.name}"
}

# ---------------------------------------------------------------------------
# ECR
# ---------------------------------------------------------------------------
resource "aws_ecr_repository" "api" {
  name                 = "${var.project_name}/api"
  image_tag_mutability = "IMMUTABLE" # commit-SHA tags can never be overwritten
  force_delete         = var.ecr_force_delete

  image_scanning_configuration {
    scan_on_push = true # basic scanning, no extra charge
  }

  encryption_configuration {
    encryption_type = "AES256" # KMS would add per-request cost for no benefit here
  }
}

resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Expire untagged images after 1 day"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 1
        }
        action = { type = "expire" }
      },
      {
        rulePriority = 2
        description  = "Keep only the most recent images"
        selection = {
          tagStatus   = "any"
          countType   = "imageCountMoreThan"
          countNumber = var.ecr_images_to_keep
        }
        action = { type = "expire" }
      },
    ]
  })
}

# Lets the Lambda service pull images for this function only.
resource "aws_ecr_repository_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "LambdaImagePull"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
      Condition = {
        StringLike = { "aws:sourceArn" = "${local.function_arn}*" }
      }
    }]
  })
}

# ---------------------------------------------------------------------------
# Logs
# ---------------------------------------------------------------------------
resource "aws_cloudwatch_log_group" "api" {
  name              = local.log_group_name
  retention_in_days = var.log_retention_days
}

# ---------------------------------------------------------------------------
# Lambda execution role (least privilege: write to its own log group only)
# ---------------------------------------------------------------------------
data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

resource "aws_iam_role" "lambda" {
  name               = "${local.name}-exec"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "lambda_logs" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.api.arn}:*"]
  }
}

resource "aws_iam_role_policy" "lambda_logs" {
  name   = "write-own-logs"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda_logs.json
}

# ---------------------------------------------------------------------------
# Database connection string: SSM Parameter Store SecureString (standard tier and the AWS managed
# key aws/ssm, both free). value_wo is write-only, so the secret is in neither the state nor the
# Lambda configuration. To change it: TF_VAR_database_url=... and database_url_version + 1.
# ---------------------------------------------------------------------------
resource "aws_ssm_parameter" "database_url" {
  name             = "/${var.project_name}/${var.environment}/database-url"
  description      = "MongoDB Atlas connection string of the API"
  type             = "SecureString"
  tier             = "Standard"
  value_wo         = var.database_url
  value_wo_version = var.database_url_version

  lifecycle {
    precondition {
      condition     = var.database_url != null || var.database_url_version == 1
      error_message = "Set TF_VAR_database_url when changing database_url_version."
    }
  }
}

# Decrypting with the AWS managed key aws/ssm needs no KMS statement: its key policy allows any
# principal of the account that may call SSM.
data "aws_iam_policy_document" "lambda_database_url" {
  statement {
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.database_url.arn]
  }
}

resource "aws_iam_role_policy" "lambda_database_url" {
  name   = "read-database-url"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda_database_url.json
}

# ---------------------------------------------------------------------------
# Lambda function + Function URL
# ---------------------------------------------------------------------------
resource "aws_lambda_function" "api" {
  function_name = local.name
  role          = aws_iam_role.lambda.arn
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.api.repository_url}:${var.image_tag}"
  architectures = ["arm64"] # Graviton: ~20% cheaper per GB-second than x86_64

  memory_size                    = var.lambda_memory_mb
  timeout                        = var.lambda_timeout_seconds
  reserved_concurrent_executions = var.lambda_reserved_concurrency

  environment {
    variables = {
      NODE_ENV  = "production"
      LOG_LEVEL = "info"
      # Only the name: the app reads the SecureString at cold start (apps/api/src/database).
      DATABASE_URL_PARAMETER = aws_ssm_parameter.database_url.name
      TASKS_LIST_LIMIT       = "1000"
      COGNITO_USER_POOL_ID   = aws_cognito_user_pool.users.id
      COGNITO_CLIENT_ID      = aws_cognito_user_pool_client.web.id
    }
  }

  logging_config {
    log_format = "Text" # the app already writes one JSON object per line
    log_group  = aws_cloudwatch_log_group.api.name
  }

  depends_on = [
    aws_iam_role_policy.lambda_logs,
    aws_iam_role_policy.lambda_database_url,
    aws_ecr_repository_policy.api,
  ]

  lifecycle {
    # CI deploys new images with `aws lambda update-function-code`. Ignoring the
    # image here stops `terraform apply` from rolling production back to var.image_tag.
    ignore_changes = [image_uri]
  }
}

resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE" # public API called directly from the browser

  # CORS is answered by the Function URL itself. The app does not set CORS headers
  # in Lambda: duplicated Access-Control-* headers are rejected by browsers.
  cors {
    allow_origins = var.cors_allowed_origins
    allow_methods = ["GET", "POST", "DELETE"]
    allow_headers = ["authorization", "content-type"]
    # Lets the web app read the request id and show it with server errors.
    expose_headers = ["x-request-id"]
    max_age        = 3600
  }
}

# Public Function URLs need two resource-policy statements:
# - lambda:InvokeFunctionUrl (Sid FunctionURLAllowPublicAccess) is added by AWS itself when a
#   Function URL with authorization_type NONE is created. Declaring it here as well fails with
#   409 "statement id already exists" (seen on the first apply, 2026-12-20), so it is not managed.
# - lambda:InvokeFunction via the Function URL (required since Oct 2025) is not added automatically.
resource "aws_lambda_permission" "function_url_invoke" {
  statement_id             = "FunctionURLAllowInvokeAction"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.api.function_name
  principal                = "*"
  invoked_via_function_url = true
}

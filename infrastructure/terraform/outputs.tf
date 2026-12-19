output "ecr_repository_url" {
  description = "Push images here, tagged with the commit SHA."
  value       = aws_ecr_repository.api.repository_url
}

output "lambda_function_name" {
  value = aws_lambda_function.api.function_name
}

output "function_url" {
  description = "Public API base URL. Use it (without the trailing slash) as NEXT_PUBLIC_API_URL."
  value       = aws_lambda_function_url.api.function_url
}

output "github_deploy_role_arn" {
  description = "Set as the AWS_DEPLOY_ROLE_ARN variable of the GitHub 'production' environment."
  value       = aws_iam_role.github_deploy.arn
}

output "log_group_name" {
  value = aws_cloudwatch_log_group.api.name
}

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

output "cognito_user_pool_id" {
  description = "Cognito user pool id (API env COGNITO_USER_POOL_ID)."
  value       = aws_cognito_user_pool.users.id
}

output "cognito_client_id" {
  description = "Web app client id (API env COGNITO_CLIENT_ID, web env NEXT_PUBLIC_COGNITO_CLIENT_ID)."
  value       = aws_cognito_user_pool_client.web.id
}

output "cognito_domain_url" {
  description = "Managed login base URL (web env NEXT_PUBLIC_COGNITO_DOMAIN)."
  value       = "https://${aws_cognito_user_pool_domain.auth.domain}.auth.${var.aws_region}.amazoncognito.com"
}

output "google_redirect_uri" {
  description = "Authorized redirect URI to register in the Google OAuth client."
  value       = "https://${aws_cognito_user_pool_domain.auth.domain}.auth.${var.aws_region}.amazoncognito.com/oauth2/idpresponse"
}

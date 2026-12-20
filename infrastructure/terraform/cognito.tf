# Sign-up and sign-in with Amazon Cognito (Essentials tier: 10,000 monthly active users free,
# not time-limited). The web app uses the Cognito managed login pages with the authorization
# code flow + PKCE; the API only verifies access tokens (aws-jwt-verify), no secrets involved.

locals {
  cognito_domain_prefix = coalesce(var.cognito_domain_prefix, "${var.project_name}-${var.environment}-auth")
  # Where Cognito may redirect after sign-in / sign-out: the deployed site plus local dev.
  auth_app_origins = distinct(concat(var.cors_allowed_origins, var.auth_extra_origins))
  google_enabled   = var.google_client_id != ""
}

resource "aws_cognito_user_pool" "users" {
  name           = "${var.project_name}-${var.environment}-users"
  user_pool_tier = "ESSENTIALS"
  # Learning stack: `terraform destroy` must be able to remove the pool. Set ACTIVE for real users.
  deletion_protection = var.cognito_deletion_protection ? "ACTIVE" : "INACTIVE"

  # Users sign in with their email address, which Cognito verifies with a one-time code.
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  username_configuration {
    case_sensitive = false
  }

  admin_create_user_config {
    allow_admin_create_user_only = false # self-service sign-up
  }

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # Cognito's built-in sender: free, but limited to 50 emails a day. Enough for a demo;
  # switch to SES (DEVELOPER) before inviting real users.
  email_configuration {
    email_sending_account = "COGNITO_DEFAULT"
  }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
  }
}

resource "aws_cognito_user_pool_domain" "auth" {
  domain                = local.cognito_domain_prefix
  user_pool_id          = aws_cognito_user_pool.users.id
  managed_login_version = 2 # the newer managed login pages (v1 is the classic hosted UI)
}

# Optional "Sign in with Google". Off until google_client_id/google_client_secret are set
# (OAuth client from Google Cloud Console, redirect URI = <cognito domain>/oauth2/idpresponse).
resource "aws_cognito_identity_provider" "google" {
  count         = local.google_enabled ? 1 : 0
  user_pool_id  = aws_cognito_user_pool.users.id
  provider_name = "Google"
  provider_type = "Google"

  provider_details = {
    client_id        = var.google_client_id
    client_secret    = var.google_client_secret
    authorize_scopes = "openid email profile"
  }

  attribute_mapping = {
    email          = "email"
    email_verified = "email_verified"
    username       = "sub"
  }
}

# Public client (no secret): a static site cannot keep one. PKCE protects the code exchange.
resource "aws_cognito_user_pool_client" "web" {
  name         = "web"
  user_pool_id = aws_cognito_user_pool.users.id

  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email", "profile"]
  supported_identity_providers         = concat(["COGNITO"], local.google_enabled ? ["Google"] : [])
  # Trailing slash: the static export uses trailingSlash, so the page lives at /auth/callback/.
  callback_urls = [for origin in local.auth_app_origins : "${origin}/auth/callback/"]
  logout_urls   = [for origin in local.auth_app_origins : "${origin}/"]

  # Browsers authenticate only through the managed login pages. ADMIN_USER_PASSWORD_AUTH is
  # callable only with IAM credentials (cognito-idp:AdminInitiateAuth), never from the
  # internet: it lets the operator get a token for end-to-end checks against the live API.
  # REFRESH_TOKEN_AUTH (InitiateAuth) is not allowed together with rotation; the browser refreshes
  # through the /oauth2/token endpoint instead.
  explicit_auth_flows           = ["ALLOW_ADMIN_USER_PASSWORD_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  # Lets sign-out revoke the refresh token (and the tokens issued from it) at /oauth2/revoke.
  enable_token_revocation = true

  # Every refresh returns a new refresh token and invalidates the old one (after a short grace
  # period for retries), so a stolen refresh token stops working at the next legitimate refresh.
  # The session still ends refresh_token_validity days after sign-in.
  refresh_token_rotation {
    feature                    = "ENABLED"
    retry_grace_period_seconds = 10
  }

  access_token_validity  = 60
  id_token_validity      = 60
  refresh_token_validity = 30
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }

  depends_on = [aws_cognito_identity_provider.google]
}

# Managed login v2 needs a branding style per app client; Cognito's default look is used.
resource "aws_cognito_managed_login_branding" "web" {
  user_pool_id                = aws_cognito_user_pool.users.id
  client_id                   = aws_cognito_user_pool_client.web.id
  use_cognito_provided_values = true
}

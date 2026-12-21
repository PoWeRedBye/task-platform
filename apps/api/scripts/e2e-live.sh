#!/usr/bin/env bash
# Runs scripts/e2e-live.mjs against the deployed API as a real Cognito user.
# Needs AWS credentials allowed to read the Lambda configuration and to call
# cognito-idp:AdminInitiateAuth (the GitHub deploy role, or the operator's profile),
# plus the two test users E2E_USERNAME / E2E_PASSWORD and E2E_OTHER_USERNAME / E2E_OTHER_PASSWORD
# (both required: isolation between users is part of the check). E2E_RUN_ID names the run's data
# namespace (required with --cleanup and in CI). Pool id, client id and URL are read from the
# function, so they always match what is deployed.
#   usage: e2e-live.sh [--cleanup]
set -euo pipefail

function_name="${FUNCTION_NAME:-task-platform-prod-api}"
: "${E2E_USERNAME:?E2E_USERNAME is required}"
: "${E2E_PASSWORD:?E2E_PASSWORD is required}"
: "${E2E_OTHER_USERNAME:?E2E_OTHER_USERNAME is required}"
: "${E2E_OTHER_PASSWORD:?E2E_OTHER_PASSWORD is required}"

config=$(aws lambda get-function-configuration --function-name "$function_name" \
  --query 'Environment.Variables.{pool:COGNITO_USER_POOL_ID,client:COGNITO_CLIENT_ID}' --output json)
pool=$(jq -r .pool <<<"$config")
client=$(jq -r .client <<<"$config")
api_url=$(aws lambda get-function-url-config --function-name "$function_name" --query FunctionUrl --output text)

# Credentials go through the environment and a private temp file, never a command line, so the
# password does not appear in `ps` (jq reads it with env.P).
sign_in() {
  local request token
  request=$(mktemp)
  chmod 600 "$request"
  P="$2" jq -n --arg pool "$pool" --arg client "$client" --arg u "$1" \
    '{UserPoolId: $pool, ClientId: $client, AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
      AuthParameters: {USERNAME: $u, PASSWORD: env.P}}' >"$request"
  token=$(aws cognito-idp admin-initiate-auth --cli-input-json "file://$request" \
    --query AuthenticationResult.AccessToken --output text) || { rm -f "$request"; return 1; }
  rm -f "$request"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$token" >&2; fi
  printf '%s' "$token"
}

ACCESS_TOKEN=$(sign_in "$E2E_USERNAME" "$E2E_PASSWORD")
OTHER_ACCESS_TOKEN=$(sign_in "$E2E_OTHER_USERNAME" "$E2E_OTHER_PASSWORD")

script_dir=$(cd "$(dirname "$0")" && pwd)
API_URL="$api_url" ACCESS_TOKEN="$ACCESS_TOKEN" OTHER_ACCESS_TOKEN="$OTHER_ACCESS_TOKEN" node "$script_dir/e2e-live.mjs" "$@"

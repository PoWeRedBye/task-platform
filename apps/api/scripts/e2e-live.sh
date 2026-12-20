#!/usr/bin/env bash
# Runs scripts/e2e-live.mjs against the deployed API as a real Cognito user.
# Needs AWS credentials allowed to read the Lambda configuration and to call
# cognito-idp:AdminInitiateAuth (the GitHub deploy role, or the operator's profile),
# plus E2E_USERNAME / E2E_PASSWORD. Pool id, client id and URL are read from the function,
# so they always match what is deployed.
#   usage: e2e-live.sh [--cleanup]
set -euo pipefail

function_name="${FUNCTION_NAME:-task-platform-prod-api}"
: "${E2E_USERNAME:?E2E_USERNAME is required}"
: "${E2E_PASSWORD:?E2E_PASSWORD is required}"

config=$(aws lambda get-function-configuration --function-name "$function_name" \
  --query 'Environment.Variables.{pool:COGNITO_USER_POOL_ID,client:COGNITO_CLIENT_ID}' --output json)
pool=$(jq -r .pool <<<"$config")
client=$(jq -r .client <<<"$config")
api_url=$(aws lambda get-function-url-config --function-name "$function_name" --query FunctionUrl --output text)

# Credentials go through a private temp file, not the command line (no password in `ps`).
request=$(mktemp)
trap 'rm -f "$request"' EXIT
chmod 600 "$request"
jq -n --arg pool "$pool" --arg client "$client" --arg u "$E2E_USERNAME" --arg p "$E2E_PASSWORD" \
  '{UserPoolId: $pool, ClientId: $client, AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
    AuthParameters: {USERNAME: $u, PASSWORD: $p}}' >"$request"
ACCESS_TOKEN=$(aws cognito-idp admin-initiate-auth --cli-input-json "file://$request" \
  --query AuthenticationResult.AccessToken --output text)
rm -f "$request"
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$ACCESS_TOKEN"; fi

script_dir=$(cd "$(dirname "$0")" && pwd)
API_URL="$api_url" ACCESS_TOKEN="$ACCESS_TOKEN" node "$script_dir/e2e-live.mjs" "$@"

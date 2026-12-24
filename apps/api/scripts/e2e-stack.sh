#!/usr/bin/env bash
# End-to-end check of the services running on the local stack (`make dev`: the task API on :3000,
# the identity service on :3002): makes sure the two e2e users exist in cognito-local, signs both
# in and runs e2e-stack.mjs with their access tokens. Isolation between the two users is part of
# the check.
#   usage: e2e-stack.sh [--cleanup]
# Overrides: API_URL, IDENTITY_URL, COGNITO_ENDPOINT, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID,
# E2E_RUN_ID.
set -euo pipefail

api_url="${API_URL:-http://localhost:3000}"
identity_url="${IDENTITY_URL:-http://localhost:3002}"
cognito="${COGNITO_ENDPOINT:-http://localhost:9229}"
pool="${COGNITO_USER_POOL_ID:-local_taskplatform}"
client="${COGNITO_CLIENT_ID:-taskplatformweb}"
user="e2e-user@task-platform.local"
other="e2e-other@task-platform.local"
# Users of the local emulator only, recreated on demand: not a secret. It still goes through the
# environment (jq reads env.P), never a command line.
export P='e2e local password'

# One user pool API call; the JSON request on stdin, the answer on stdout. Fails on an error answer.
user_pool() {
  curl -fsS -X POST "$cognito/" \
    -H 'content-type: application/x-amz-json-1.1' \
    -H "x-amz-target: AWSCognitoIdentityProviderService.$1" \
    --data-binary @-
}

# Creates the user unless it exists, and (re)sets its password as permanent.
ensure_user() {
  jq -n --arg pool "$pool" --arg u "$1" \
    '{UserPoolId: $pool, Username: $u, MessageAction: "SUPPRESS",
      UserAttributes: [{Name: "email", Value: $u}, {Name: "email_verified", Value: "true"}]}' |
    user_pool AdminCreateUser >/dev/null 2>&1 || true
  jq -n --arg pool "$pool" --arg u "$1" \
    '{UserPoolId: $pool, Username: $u, Password: env.P, Permanent: true}' |
    user_pool AdminSetUserPassword >/dev/null
}

sign_in() {
  local token
  token=$(jq -n --arg client "$client" --arg u "$1" \
    '{ClientId: $client, AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: {USERNAME: $u, PASSWORD: env.P}}' |
    user_pool InitiateAuth | jq -r '.AuthenticationResult.AccessToken // empty')
  if [ -z "$token" ]; then
    echo "sign-in as $1 returned no access token" >&2
    return 1
  fi
  printf '%s' "$token"
}

ensure_user "$user"
ensure_user "$other"
ACCESS_TOKEN=$(sign_in "$user")
OTHER_ACCESS_TOKEN=$(sign_in "$other")

script_dir=$(cd "$(dirname "$0")" && pwd)
API_URL="$api_url" IDENTITY_URL="$identity_url" ACCESS_TOKEN="$ACCESS_TOKEN" OTHER_ACCESS_TOKEN="$OTHER_ACCESS_TOKEN" \
  node "$script_dir/e2e-stack.mjs" "$@"

#!/usr/bin/env bash
# Runs the Playwright live spec (e2e/live) against the deployed site as the e2e Cognito user.
# Needs AWS credentials that may read the Lambda configuration and call
# cognito-idp:AdminInitiateAuth (the GitHub deploy role, or the operator's profile), plus
# E2E_USERNAME / E2E_PASSWORD. E2E_RUN_ID names the run's data namespace ("[e2e <run id>] …";
# required in CI, made up for a local run). EXPECTED_VERSION (a commit SHA) makes it wait until
# the site serves that build first; LIVE_URL defaults to the Pages URL.
set -euo pipefail

: "${E2E_USERNAME:?E2E_USERNAME is required}"
: "${E2E_PASSWORD:?E2E_PASSWORD is required}"
if [ -n "${GITHUB_ACTIONS:-}" ]; then : "${E2E_RUN_ID:?E2E_RUN_ID is required in CI}"; fi
export E2E_RUN_ID="${E2E_RUN_ID:-local-$(date +%s)-$RANDOM}"
echo "run [e2e $E2E_RUN_ID]"
function_name="${FUNCTION_NAME:-task-platform-prod-api}"
export LIVE_URL="${LIVE_URL:-https://task-platform.pages.dev}"

# Cloudflare Pages builds on its own; wait (up to 10 minutes) until it serves this commit. If it
# never does, fail: testing an older build would report this commit green without checking it.
if [ -n "${EXPECTED_VERSION:-}" ]; then
  for _ in $(seq 1 40); do
    live=$(curl -fsS "$LIVE_URL/version.txt?ts=$(date +%s)" 2>/dev/null || true)
    [ "$live" = "$EXPECTED_VERSION" ] && break
    sleep 15
  done
  if [ "$live" != "$EXPECTED_VERSION" ]; then
    echo "::error::$LIVE_URL serves version '${live:-unknown}', not $EXPECTED_VERSION after 10 minutes (Cloudflare Pages build failed or is late)"
    exit 1
  fi
  echo "$LIVE_URL serves $EXPECTED_VERSION"
fi

config=$(aws lambda get-function-configuration --function-name "$function_name" \
  --query 'Environment.Variables.{pool:COGNITO_USER_POOL_ID,client:COGNITO_CLIENT_ID}' --output json)
# The password goes through the environment and a private temp file, never a command line.
request=$(mktemp)
trap 'rm -f "$request"' EXIT
chmod 600 "$request"
P="$E2E_PASSWORD" jq -n --arg pool "$(jq -r .pool <<<"$config")" --arg client "$(jq -r .client <<<"$config")" \
  --arg u "$E2E_USERNAME" \
  '{UserPoolId: $pool, ClientId: $client, AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
    AuthParameters: {USERNAME: $u, PASSWORD: env.P}}' >"$request"
E2E_REFRESH_TOKEN=$(aws cognito-idp admin-initiate-auth --cli-input-json "file://$request" \
  --query AuthenticationResult.RefreshToken --output text)
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$E2E_REFRESH_TOKEN"; fi
export E2E_REFRESH_TOKEN E2E_EMAIL="$E2E_USERNAME"
unset E2E_PASSWORD

cd "$(dirname "$0")/.."
pnpm e2e:live

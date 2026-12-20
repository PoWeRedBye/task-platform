#!/usr/bin/env bash
# Applies the repository's access-control settings with the GitHub CLI. Idempotent: safe to re-run.
# Usage: infrastructure/github/apply.sh <owner/repo>
# Requires `gh auth login` as the repository owner (admin). Changes remote settings: run only on purpose.
set -euo pipefail

repo="${1:?usage: apply.sh <owner/repo>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Repository settings: delete merged branches, no auto-merge"
gh api -X PATCH "repos/$repo" -F delete_branch_on_merge=true -F allow_auto_merge=false >/dev/null

echo "==> Actions: read-only GITHUB_TOKEN by default; workflows cannot approve pull requests"
gh api -X PUT "repos/$repo/actions/permissions/workflow" \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false

echo "==> Actions: workflows from forks wait for owner approval (all outside contributors)"
gh api -X PUT "repos/$repo/actions/permissions/fork-pr-contributor-approval" \
  -f approval_policy=all_external_contributors

echo "==> Environment 'production': deployments only from main"
gh api -X PUT "repos/$repo/environments/production" --input - >/dev/null <<'JSON'
{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
policies="$(gh api "repos/$repo/environments/production/deployment-branch-policies" --jq '.branch_policies[].name')"
if ! grep -qx main <<<"$policies"; then
  gh api -X POST "repos/$repo/environments/production/deployment-branch-policies" \
    -f name=main -f type=branch >/dev/null
fi

echo "==> Ruleset 'Protect main'"
existing="$(gh api "repos/$repo/rulesets" --jq '.[] | select(.name == "Protect main") | .id')"
if [ -n "$existing" ]; then
  gh api -X PUT "repos/$repo/rulesets/$existing" --input "$here/ruleset-main.json" >/dev/null
else
  gh api -X POST "repos/$repo/rulesets" --input "$here/ruleset-main.json" >/dev/null
fi

echo "==> Done. Verify with: infrastructure/github/verify.sh $repo"

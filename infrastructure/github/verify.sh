#!/usr/bin/env bash
# Read-only report of the settings that apply.sh manages. Usage: verify.sh <owner/repo>
set -euo pipefail
repo="${1:?usage: verify.sh <owner/repo>}"

echo "== Repository"
gh api "repos/$repo" --jq '"visibility=\(.visibility) owner=\(.owner.login) (\(.owner.type)) delete_branch_on_merge=\(.delete_branch_on_merge)"'
echo "== Collaborators with access (should be the owner only)"
gh api "repos/$repo/collaborators" --jq '.[] | "\(.login): \(.role_name)"'
echo "== Actions workflow permissions"
gh api "repos/$repo/actions/permissions/workflow"
echo
echo "== Fork PR workflow approval"
gh api "repos/$repo/actions/permissions/fork-pr-contributor-approval"
echo
echo "== Environment production: branch policies"
gh api "repos/$repo/environments/production/deployment-branch-policies" --jq '.branch_policies[] | "\(.type): \(.name)"'
echo "== Rules in effect on main (as GitHub evaluates them)"
gh api "repos/$repo/rules/branches/main" --jq '.[] | "\(.type) \(.parameters // {} | tostring)"'
echo "== Ruleset bypass actors"
id="$(gh api "repos/$repo/rulesets" --jq '.[] | select(.name == "Protect main") | .id')"
gh api "repos/$repo/rulesets/$id" --jq '.bypass_actors, .enforcement'

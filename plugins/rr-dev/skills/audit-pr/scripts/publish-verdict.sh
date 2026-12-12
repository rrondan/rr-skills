#!/usr/bin/env bash
# Publishes the verdict as a comment, then as the commit status "audit-pr" on the
# audited commit.
#
#   publish-verdict.sh [--dry-run] <audit-dir> <blocking-count> [passed|failed|not-run]
#
# <audit-dir> is the directory collect-context.sh printed, with the body of the
# verdict in verdict.md. The last argument is the result of the local run; it is
# required when the facts say tests=local or tests=ask.
#
# The header and the state come from the facts, not from the caller. The comment
# goes first: if anything fails, there is no status and the merge stays blocked.
set -euo pipefail

die() { echo "audit-pr: $*" >&2; exit 1; }

dry_run=no
if [[ "${1:-}" == --dry-run ]]; then dry_run=yes; shift; fi
dir="${1:-}"; blocking="${2:-}"; local_run="${3:-}"
[[ -f "$dir/facts" ]] || die "no facts file in '$dir'"
[[ -s "$dir/verdict.md" ]] || die "no verdict.md in '$dir'"
[[ "$blocking" =~ ^[0-9]+$ ]] || die "the second argument must be the number of blocking findings"
grep -q '^## Limits' "$dir/verdict.md" || die "verdict.md has no '## Limits' section"

fact() { sed -n "s/^$1=//p" "$dir/facts" | head -n 1; }
pr="$(fact pr)"; repo="$(fact repo)"; head="$(fact head)"; rules="$(fact rules)"
stack="$(fact stack)"; ci="$(fact ci)"; tests="$(fact tests)"; base_ref="$(fact base_ref)"

if [[ -n "$local_run" && "$local_run" != not-run && "$tests" != local && "$tests" != ask ]]; then
  die "nothing could be run locally (tests=$tests), so '$local_run' is not a valid result"
fi

reduced=no
[[ "$rules" == project && -z "$(fact missing_includes)" ]] || reduced=yes

case "$tests" in
  ci)
    checks="CI on this commit: **$ci**. $(fact ci_summary)"
    [[ "$ci" != fail || "$blocking" -gt 0 ]] || die "CI failed, so the verdict needs at least one blocking finding" ;;
  wait) die "CI has not finished; run the audit again when it does" ;;
  local|ask)
    case "$local_run" in
      passed) checks="No CI result. Local run on this commit: **passed**." ;;
      failed)
        checks="No CI result. Local run on this commit: **failed**."
        [[ "$blocking" -gt 0 ]] || die "the local run failed, so the verdict needs at least one blocking finding" ;;
      not-run) checks="No CI result, and nothing was run locally."; reduced=yes ;;
      *) die "tests=$tests needs a third argument: passed, failed or not-run" ;;
    esac ;;
  *)
    checks="No CI result, and nothing was run locally (${tests#none:})."
    reduced=yes ;;
esac

case "$rules" in
  project) rules_line="Audited with the rules in \`REVIEW.md\` from \`$base_ref\`." ;;
  defaults) rules_line="**Audited without project rules; the $stack defaults were used.**" ;;
  *) rules_line="**Audited without project rules and without a known stack: static review only.**" ;;
esac
[[ -z "$(fact missing_includes)" ]] || rules_line+=" Files it includes that do not exist there: $(fact missing_includes)."

scope=""
[[ "$reduced" == no ]] || scope=", reduced scope"
if [[ "$blocking" -gt 0 ]]; then state=failure; result="$blocking blocking"
else state=success; result="no blocking findings"
fi

case "$(fact checkout)" in
  match) checkout_line="The local checkout is this commit." ;;
  uncommitted-changes) checkout_line="The local checkout is this commit plus uncommitted changes, so no local command was run." ;;
  *) checkout_line="The local checkout is another commit, so no local command was run." ;;
esac

{
  echo "$rules_line"
  echo
  echo "## audit-pr: $result$scope"
  echo
  echo "- Commit: \`$head\`"
  echo "- $checks"
  echo "- $checkout_line"
  echo
  tr -d '\r' < "$dir/verdict.md"
} > "$dir/comment.md"

if [[ "$dry_run" == yes ]]; then
  echo "dry run: nothing was published"
  echo "status: $state ($result$scope) on $repo@$head"
  cat "$dir/comment.md"
  exit 0
fi

current="$(gh pr view "$pr" -R "$repo" --json headRefOid -q .headRefOid)"
[[ "$current" == "$head" ]] || die "#$pr moved to $current; the verdict is for $head. Run the audit again"

url="$(gh pr comment "$pr" -R "$repo" --body-file "$dir/comment.md" | grep -m 1 '^https://')"
[[ -n "$url" ]] || die "the comment was not confirmed; no status was published"
gh api "repos/$repo/statuses/$head" -f state="$state" -f context=audit-pr \
  -f description="$result$scope" -f target_url="$url" --silent
echo "comment: $url"
echo "status: $state ($result$scope) on $head"

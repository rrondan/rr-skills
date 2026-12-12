#!/usr/bin/env bash
# Finds the audit-pr verdict of the last commit of a pull request and says where
# its findings can be fixed.
#
#   collect-verdict.sh [--new-branch] <pr-number> <output-parent-dir>
#
# Without --new-branch, the fixes go on the branch of the pull request, which must
# be checked out. With it, they go on a new branch from the default branch; use it
# when the pull request is closed or will not be merged.
#
# It adds to the directory of collect-context.sh:
#
#   published-verdict.md  the comment that holds the verdict
#   fix/                  facts and commands for run-verification.sh
set -euo pipefail

die() { echo "fix-pr: $*" >&2; exit 1; }
# By content: a file whose only change is its line endings does not count.
clean() { git diff --quiet HEAD 2>/dev/null && [[ -z "$(git ls-files --others --exclude-standard)" ]]; }

new_branch=no
if [[ "${1:-}" == --new-branch ]]; then new_branch=yes; shift; fi
pr="${1:-}"; parent="${2:-}"
[[ "$pr" =~ ^[0-9]+$ ]] || die "the first argument must be a pull request number"
[[ -n "$parent" ]] || die "the second argument must be an output directory"

if command -v cygpath >/dev/null; then native() { cygpath -m "$1"; }; else native() { echo "$1"; }; fi
audit="$(cd "$(dirname "$(native "${BASH_SOURCE[0]}")")/../../audit-pr/scripts" && pwd)"

cd "$(git rev-parse --show-toplevel)"

context="$(bash "$audit/collect-context.sh" "$pr" "$parent")" || die "cannot read pull request #$pr"
dir="$(sed -n 's/^dir=//p' <<<"$context")"
fact() { sed -n "s/^$1=//p" <<<"$context" | head -n 1; }
repo="$(fact repo)"; head="$(fact head)"; me="$(fact me)"; commands="$(fact commands)"
[[ "$(fact author)" == "$me" ]] || die "#$pr belongs to $(fact author); this only fixes your own pull requests"

# The verdict is the comment that the status of the last commit links to. A
# comment that only looks like a verdict is never read.
IFS=$'\t' read -r state url creator < <(gh api "repos/$repo/commits/$head/statuses?per_page=100" \
  -q '[.[] | select(.context == "audit-pr")][0] // empty | [.state, .target_url, .creator.login] | @tsv') ||
  die "the last commit of #$pr (${head:0:9}) has no audit; run audit-pr first"
[[ "$creator" == "$me" ]] || die "the audit-pr status was set by $creator, not by you"
[[ "$url" =~ /pull/$pr#issuecomment-([0-9]+)$ ]] || die "the audit-pr status does not link to a comment on #$pr"
comment="${BASH_REMATCH[1]}"
[[ "$(gh api "repos/$repo/issues/comments/$comment" -q .user.login)" == "$me" ]] || die "the verdict was not written by you"
gh api "repos/$repo/issues/comments/$comment" -q .body | tr -d '\r' > "$dir/published-verdict.md"
grep -qF "Commit: \`$head\`" "$dir/published-verdict.md" || die "the linked comment is not the verdict of ${head:0:9}"

IFS=$'\t' read -r pr_state branch < <(gh pr view "$pr" --json state,headRefName -q '[.state, .headRefName] | @tsv')
default_branch="$(gh repo view --json defaultBranchRef -q .defaultBranchRef.name)"
clean || die "the checkout has uncommitted changes; commit them or use another checkout"

mkdir -p "$dir/fix"
if [[ "$new_branch" == yes ]]; then
  git fetch -q origin "+refs/heads/$default_branch:refs/remotes/origin/$default_branch" || die "cannot fetch $default_branch"
  start="$(git rev-parse "refs/remotes/origin/$default_branch")"
  target="a new branch from origin/$default_branch"
  # The commands of the branch the fix will be merged into.
  if git show "$start:REVIEW.md" 2>/dev/null | tr -d '\r' | awk -f "$(native "$audit/commands.awk")" > "$dir/fix/commands.txt" &&
    [[ -s "$dir/fix/commands.txt" ]]; then commands=project
  elif [[ "$(fact stack)" != none ]]; then commands=defaults
  else commands=none
  fi
else
  [[ "$pr_state" == OPEN ]] || die "#$pr is $pr_state; use --new-branch"
  [[ "$(git rev-parse HEAD)" == "$head" && "$(git branch --show-current)" == "$branch" ]] ||
    die "check out $branch at ${head:0:9} first, or use --new-branch"
  start="$head"
  target="$branch"
  [[ ! -f "$dir/commands.txt" ]] || cp "$dir/commands.txt" "$dir/fix/commands.txt"
fi
[[ -s "$dir/fix/commands.txt" ]] || rm -f "$dir/fix/commands.txt"
printf 'author=%s\nhead=current\ntests=local\n' "$me" > "$dir/fix/facts"

cat <<EOF
dir=$dir
pr=$pr
pr_state=$pr_state
audited=$head
verdict=$state
verdict_url=$url
target=$target
start=$start
commands=$commands
stack_file=$(fact stack_file)
EOF

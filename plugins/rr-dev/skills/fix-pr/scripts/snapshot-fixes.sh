#!/usr/bin/env bash
# Prepares the fixes of fix-pr for a private review, before anything is published.
#
#   snapshot-fixes.sh <dir> <start>
#
# <dir> is the directory of collect-verdict.sh and <start> the commit the fixes
# start from. Run it inside the repository, with the fixes committed. It never
# changes the working tree. It creates <dir>/self/ in the layout the reviewers of
# audit-pr read, holding only the commits start..HEAD:
#
#   pr.md         the subjects of those commits; their bodies may hold the author's reasons
#   pr.diff       start..HEAD
#   files.txt     added, deleted and path of each changed file ("-" means binary)
#   rules.md      the rules of the audit (if there are any)
#   base/ head/   full snapshots of start and HEAD
set -euo pipefail

die() { echo "fix-pr: $*" >&2; exit 1; }
# By content: a file whose only change is its line endings does not count.
clean() { git diff --quiet HEAD 2>/dev/null && [[ -z "$(git ls-files --others --exclude-standard)" ]]; }

dir="${1:-}"; start="${2:-}"
[[ -f "$dir/facts" ]] || die "the first argument must be the directory of collect-verdict.sh"
[[ -n "$start" ]] || die "the second argument must be the start commit"

if command -v cygpath >/dev/null; then native() { cygpath -m "$1"; }; else native() { echo "$1"; }; fi

cd "$(git rev-parse --show-toplevel)"
clean || die "commit the fixes first; the checkout has uncommitted changes"
head="$(git rev-parse HEAD)"
start="$(git rev-parse "$start^{commit}")" || die "unknown start commit"
[[ "$head" != "$start" ]] || die "there are no fix commits after ${start:0:9}"
git merge-base --is-ancestor "$start" "$head" || die "${start:0:9} is not an ancestor of HEAD"

out="$(cd "$dir" && pwd)/self"
rm -rf "$out"
mkdir "$out"

g() { git -c core.quotePath=false "$@"; }
g diff --no-ext-diff --no-textconv --no-color "$start" "$head" > "$out/pr.diff"
g diff --numstat --no-renames "$start" "$head" > "$out/files.txt"
[[ -s "$out/files.txt" ]] || die "the fix commits change nothing"
{ echo "# Fixes made after an audit"; echo; g log --reverse --format='- %s' "$start..$head"; } > "$out/pr.md"

# A private index, as in collect-context.sh.
snapshot() {
  GIT_INDEX_FILE="$out/index" git read-tree "$1"
  GIT_INDEX_FILE="$out/index" git -c core.longPaths=true -c core.symlinks=false \
    checkout-index -a -q --prefix="$(native "$out")/$2/"
  rm -f "$out/index"
}
snapshot "$start" base
snapshot "$head" head

[[ ! -f "$dir/rules.md" ]] || cp "$dir/rules.md" "$out/rules.md"
rules_changed=no
if cut -f3 "$out/files.txt" | grep -qxiE '(.*/)?(REVIEW|CLAUDE)\.md'; then rules_changed=yes; fi

echo "dir=$(native "$out")"
echo "head=$head"
grep -E '^(rules|stack)=' "$dir/facts"
echo "rules_changed_by_pr=$rules_changed"
echo "changed_files=$(wc -l < "$out/files.txt" | tr -d ' ')"
echo "diff_lines=$(wc -l < "$out/pr.diff" | tr -d ' ')"

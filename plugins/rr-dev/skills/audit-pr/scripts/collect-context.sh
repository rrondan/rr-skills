#!/usr/bin/env bash
# Collects everything an audit reads, pinned to exact commits.
#
#   collect-context.sh <pr-number> <output-parent-dir>
#
# Run it inside the repository. It never changes the working tree and never runs
# code from the pull request. It creates <output-parent-dir>/audit-<pr>-<sha>/ with:
#
#   facts         key=value lines; the only input of the audit's decisions
#   pr.md         title and body of the pull request (untrusted text)
#   issues.md     the issues it says it closes, title and body (untrusted text)
#   pr.diff       merge-base..head
#   files.txt     added, deleted and path of each changed file ("-" means binary)
#   rules.md      REVIEW.md of the base branch with its includes (if it exists)
#   commands.txt  commands of its "## Verification" section (if it exists)
#   since.diff, since-files.txt   what changed after the last full audit (if "since" is not none)
#   base/ head/   full snapshots of both commits
#
# Next to it, and not inside because the reviewers must not read it:
#
#   audit-<pr>-<sha>-history.md   your earlier verdicts and answers on the pull request
set -euo pipefail

die() { echo "audit-pr: $*" >&2; exit 1; }
# By content: a file whose only change is its line endings does not count.
clean() { git diff --quiet HEAD 2>/dev/null && [[ -z "$(git ls-files --others --exclude-standard)" ]]; }

pr="${1:-}"; parent="${2:-}"
[[ "$pr" =~ ^[0-9]+$ ]] || die "the first argument must be a pull request number"
[[ -n "$parent" ]] || die "the second argument must be an output directory"

if command -v cygpath >/dev/null; then native() { cygpath -m "$1"; }; else native() { echo "$1"; }; fi

skill_dir="$(cd "$(dirname "$(native "${BASH_SOURCE[0]}")")/.." && pwd)"
cd "$(git rev-parse --show-toplevel)"

repo="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
IFS=$'\t' read -r head base_ref author < <(gh pr view "$pr" --json headRefOid,baseRefName,author \
  -q '[.headRefOid, .baseRefName, .author.login] | @tsv') || die "cannot read pull request #$pr"
me="$(gh api user -q .login)"
[[ -n "$repo" && -n "$head" && -n "$base_ref" && -n "$author" && -n "$me" ]] || die "gh returned incomplete data for #$pr"

git fetch -q origin "+refs/heads/$base_ref:refs/remotes/origin/$base_ref" || die "cannot fetch the base branch $base_ref"
git fetch -q origin "refs/pull/$pr/head" || die "cannot fetch the head of #$pr"
git cat-file -e "$head^{commit}" 2>/dev/null || die "the pull request changed while it was being read; run the audit again"
base="$(git rev-parse "refs/remotes/origin/$base_ref")"
merge_base="$(git merge-base "$base" "$head")" || die "the base and the head share no history"

mkdir -p "$parent"
out="$(cd "$parent" && pwd)/audit-$pr-${head:0:9}"
rm -rf "$out"
mkdir "$out"

g() { git -c core.quotePath=false "$@"; }
g diff --no-ext-diff --no-textconv --no-color "$merge_base" "$head" > "$out/pr.diff"
g diff --numstat --no-renames "$merge_base" "$head" > "$out/files.txt"
[[ -s "$out/files.txt" ]] || die "#$pr has no changes against $base_ref"
gh pr view "$pr" --json title,body -q '"# " + .title + "\n\n" + .body' > "$out/pr.md"
: > "$out/issues.md"
# By URL: an issue of another repository has the number of an unrelated one here. The verdict
# quotes what it reads, and its readers may not see a private repository other than this one:
# such an issue is not read, and not named.
closes="$(gh pr view "$pr" --json closingIssuesReferences -q '.closingIssuesReferences[].url')" \
  || die "cannot read the issues #$pr closes"
# With the host: another GitHub may have a repository of the same owner and name.
lower() { tr '[:upper:]' '[:lower:]' <<<"$1"; }
repo_url="$(gh repo view --json url -q .url)" || die "cannot read the URL of $repo"
# A visibility that cannot be read, such as without network, is not taken for public either.
private=0
unknown=0
for url in $closes; do
  [[ "$url" =~ ^https://[^/]+/[^/]+/[^/]+/issues/[0-9]+$ ]] || die "unexpected issue URL: $url"
  issue_repo="${url%/issues/*}"
  if [[ "$(lower "$issue_repo")" != "$(lower "$repo_url")" ]]; then
    visibility="$(gh repo view "$issue_repo" --json visibility -q .visibility 2>/dev/null)" || visibility=""
    if [[ -z "$visibility" ]]; then unknown=$((unknown + 1)); continue; fi
    if [[ "$visibility" != PUBLIC ]]; then private=$((private + 1)); continue; fi
  fi
  gh issue view "$url" --json url,title,body -q '"# \(.url) " + .title + "\n\n" + .body + "\n"' >> "$out/issues.md" \
    || die "cannot read issue $url"
done
if (( private + unknown )); then
  {
    printf '# Not read\n\n'
    if (( private )); then
      printf '%s issue(s) of another repository that is not public: the readers of the verdict may not see them.\n' "$private"
    fi
    if (( unknown )); then
      printf '%s issue(s) of another repository whose visibility could not be read: they are left out to be safe.\n' "$unknown"
    fi
  } >> "$out/issues.md"
fi

# A private index instead of "git archive": the pull request cannot hide a file
# from the snapshot with an export-ignore attribute. Links become plain files.
snapshot() {
  GIT_INDEX_FILE="$out/index" git read-tree "$1"
  GIT_INDEX_FILE="$out/index" git -c core.longPaths=true -c core.symlinks=false \
    checkout-index -a -q --prefix="$(native "$out")/$2/"
  rm -f "$out/index"
}
snapshot "$base" base
snapshot "$head" head

# What was already said. Only comments of the authenticated account: anybody can
# write one that looks like an answer.
history=none
gh api --paginate "repos/$repo/issues/$pr/comments?per_page=100" -q '.[]
  | select(.user.login == "'"$me"'") | .body |= (gsub("\r"; "") | sub("^\\s+"; ""))
  | select(.body | test("^(\\*\\*)?Audited [^\n]*\n\n## audit-pr: |^## Answer to the audit of "))
  | "<!-- \(.created_at) -->\n\(.body)\n"' > "$out-history.md" || die "cannot read the comments of #$pr"
if [[ -s "$out-history.md" ]]; then history="$(native "$out")-history.md"; else rm "$out-history.md"; fi

# Rules: always from the base branch.
rules=none
missing_includes=""
includes=()
if git cat-file -e "$base:REVIEW.md" 2>/dev/null; then
  rules=project
  git show "$base:REVIEW.md" | tr -d '\r' > "$out/review.tmp"
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" =~ ^@([^[:space:]]+)[[:space:]]*$ ]]; then
      path="${BASH_REMATCH[1]}"
      if [[ "$(git cat-file -t "$base:$path" 2>/dev/null)" == blob ]]; then
        printf '\n<!-- begin %s -->\n' "$path"
        git show "$base:$path" | tr -d '\r'
        printf '\n<!-- end %s -->\n\n' "$path"
        includes+=("$path")
      else
        missing_includes+="${missing_includes:+ }$path"
      fi
    else
      printf '%s\n' "$line"
    fi
  done < "$out/review.tmp" > "$out/rules.md"
  awk -f "$skill_dir/scripts/commands.awk" "$out/review.tmp" > "$out/commands.txt"
  rm "$out/review.tmp"
  [[ -s "$out/commands.txt" ]] || rm "$out/commands.txt"
fi
rules_changed=no
if cut -f3 "$out/files.txt" | grep -qxiE '(.*/)?(REVIEW|CLAUDE)\.md'; then rules_changed=yes; fi

# Documents only: no code, and no file that instructs an agent, which is code for this purpose.
docs_only="$(awk -F'\t' '
  { p = tolower($3) }
  p !~ /\.(md|png|jpe?g|webp|gif)$/ { code = 1 }
  p ~ /(^|\/)(review|claude|claude\.local|agents|skill)\.md$/ { code = 1 }
  p ~ /(^|\/)(\.claude|\.github|agents|commands|skills|plugins)\// { code = 1 }
  END { print code ? "no" : "yes" }' "$out/files.txt")"

# What changed since your last published audit, for the reviewer that does not read it all again.
# Only when that audit still counts: full scope, its commit is part of this one, and the rules are the
# same since then. Otherwise, and for a second audit of the same commit, "none": everything is read.
since=none
since_files=-
if [[ "$history" != none ]]; then
  read -r last_at last_sha last_scope < <(awk '
    /^<!-- [0-9TZ:-]+ -->$/ { at = $2; open = 0 }
    /^## audit-pr: / { open = 1; scope = /reduced scope/ ? "reduced" : "full" }
    open && /^- Commit: `[0-9a-f]+`$/ { sha = $3; gsub(/`/, "", sha); line = at " " sha " " scope; open = 0 }
    END { print line }' "$out-history.md") || true
  if [[ "${last_sha:-}" =~ ^[0-9a-f]{40}$ && "$last_sha" != "$head" && "$last_scope" == full ]] \
    && git merge-base --is-ancestor "$last_sha" "$head" 2>/dev/null \
    && [[ -z "$(git log -1 --format=%H --since="$last_at" "$base" -- REVIEW.md CLAUDE.md "${includes[@]}")" ]]
  then
    since="$last_sha"
    # Only files of the pull request: a merge of the base branch is not its work.
    : > "$out/since.diff"
    : > "$out/since-files.txt"
    g diff --name-only --no-renames "$since" "$head" | grep -Fxf <(cut -f3 "$out/files.txt") > "$out/since.tmp" || true
    if [[ -s "$out/since.tmp" ]]; then
      tr '\n' '\0' < "$out/since.tmp" | xargs -0 -n 50 git --literal-pathspecs -c core.quotePath=false \
        diff --no-ext-diff --no-textconv --no-color --no-renames "$since" "$head" -- > "$out/since.diff"
      tr '\n' '\0' < "$out/since.tmp" | xargs -0 -n 50 git --literal-pathspecs -c core.quotePath=false \
        diff --numstat --no-renames "$since" "$head" -- > "$out/since-files.txt"
    fi
    rm "$out/since.tmp"
    since_files=$(wc -l < "$out/since-files.txt" | tr -d ' ')
  fi
fi

# Stack: the first stacks/*.md whose "detect" file is in the root of the head.
stack=none
stack_file=none
for f in "$skill_dir"/stacks/*.md; do
  detect="$(sed -n 's/^detect: *//p' "$f" | tr -d '\r' | head -n 1)"
  if [[ -n "$detect" && -e "$out/head/$detect" ]]; then
    stack="$(sed -n 's/^name: *//p' "$f" | tr -d '\r' | head -n 1)"
    stack_file="$(native "$f")"
    break
  fi
done
if [[ "$rules" == none && "$stack" != none ]]; then rules=defaults; fi

# CI. Our own status is listed next to the real checks, so it is left out.
ci=none
ci_summary=""
if checks="$(gh pr checks "$pr" --json name,bucket \
    -q '.[] | select(.name != "audit-pr") | .bucket + "\t" + .name' 2>"$out/checks.err")" || [[ -n "$checks" ]]; then
  if [[ -n "$checks" ]]; then
    ci_summary="$(printf '%s\n' "$checks" | sort | uniq -c | awk -F'\t' '{split($1,a," "); printf "%s%s: %s (x%s)", (NR>1?"; ":""), $2, a[2], a[1]}')"
    if grep -q '^fail' <<<"$checks"; then ci=fail
    elif grep -qE '^(pending|cancel)' <<<"$checks"; then ci=pending
    elif grep -q '^pass' <<<"$checks"; then ci=pass
    fi
  fi
elif ! grep -q 'no checks reported' "$out/checks.err"; then
  die "cannot read the checks: $(cat "$out/checks.err")"
fi
rm -f "$out/checks.err"

# Local checkout.
checkout=match
if [[ "$(git rev-parse HEAD)" != "$head" ]]; then checkout=different-commit
elif ! clean; then checkout=uncommitted-changes
fi

# Who may run what. This is the only place where it is decided.
commands=none
if [[ -f "$out/commands.txt" ]]; then commands=project; elif [[ "$stack" != none ]]; then commands=defaults; fi
case "$ci" in
  pass|fail) tests=ci ;;
  pending) tests="wait" ;;
  *)
    if [[ "$commands" == none ]]; then tests=none:no-commands
    elif [[ "$checkout" != match ]]; then tests="none:$checkout"
    elif [[ "$author" != "$me" ]]; then tests=ask
    else tests=local
    fi ;;
esac

cat > "$out/facts" <<EOF
pr=$pr
repo=$repo
head=$head
base_ref=$base_ref
base=$base
merge_base=$merge_base
author=$author
me=$me
rules=$rules
rules_changed_by_pr=$rules_changed
missing_includes=$missing_includes
stack=$stack
stack_file=$stack_file
commands=$commands
ci=$ci
ci_summary=$ci_summary
checkout=$checkout
tests=$tests
changed_files=$(wc -l < "$out/files.txt" | tr -d ' ')
diff_lines=$(wc -l < "$out/pr.diff" | tr -d ' ')
docs_only=$docs_only
since=$since
since_files=$since_files
EOF
echo "dir=$(native "$out")"
echo "history=$history"
cat "$out/facts"

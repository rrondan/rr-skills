#!/usr/bin/env bash
# Publishes the evidence of a finished run in a pull request. The files go to the
# branch "qa-evidence", which has no history in common with the code, and the
# comment links each one by its commit. The checkout is not touched.
#
#   qa-publish.sh plan <run-dir> <pr>      says what would be published; sends nothing
#   qa-publish.sh publish <run-dir> <pr>   only after the user's yes
set -euo pipefail

branch=qa-evidence
limit=65000 # GitHub refuses a comment over 65536 characters.
inline_limit=3000
tick="\`"

die() { echo "qa-feature: $*" >&2; exit 1; }
if command -v cygpath >/dev/null; then native() { cygpath -m "$1"; }; else native() { echo "$1"; }; fi

command="${1:-}"; dir="${2:-}"; pr="${3:-}"
[[ "$command" == plan || "$command" == publish ]] || die "use 'plan' or 'publish', then the run directory and the pull request number"
[[ -f "$dir/facts" && -f "$dir/report.md" ]] || die "'$dir' is not a finished run; 'qa-run.sh finish' comes first"
[[ "$pr" =~ ^[0-9]+$ ]] || die "the third argument must be the number of the pull request"
dir="$(cd "$dir" && pwd)"
[[ ! -f "$dir/published" ]] || die "this run is already published: $(cat "$dir/published")"

fact() { sed -n "s/^$1=//p" "$dir/facts" | head -n 1; }
repository="$(fact repository)"; commit="$(fact commit)"
cd "$repository" || die "there is no repository '$repository'"
remote="$(git remote get-url origin)" || die "the repository has no remote 'origin'"
IFS=$'\t' read -r name visibility url < <(gh repo view "$remote" --json nameWithOwner,visibility,url \
  -q '[.nameWithOwner, .visibility, .url] | @tsv' | tr -d '\r') || die "cannot read the repository of 'origin' with gh"
[[ -n "$url" ]] || die "cannot read the repository of 'origin' with gh"
IFS=$'\t' read -r head state < <(gh pr view "$pr" -R "$url" --json headRefOid,state \
  -q '[.headRefOid, .state] | @tsv' | tr -d '\r') || die "cannot read the pull request #$pr of $name"
[[ -n "$head" ]] || die "cannot read the pull request #$pr of $name"

field() { tr -d '\r' < "$dir/$1" | awk -F'\t' -v id="$2" -v n="$3" '$1 == id { print $n }'; }
ids="$(tr -d '\r' < "$dir/cases.md" | sed -n 's/^### \(C[0-9][0-9]*\):.*/\1/p')"
evidence_of() { field results.tsv "$1" 3 | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep -vxE -- '-?' || true; }

files="$(for id in $ids; do evidence_of "$id"; done | awk '!seen[$0]++')"
while IFS= read -r file; do
  [[ -z "$file" ]] && continue
  [[ "$file" =~ ^[A-Za-z0-9._-]+$ ]] || die "the evidence file name '$file' has characters other than A-Z a-z 0-9 . _ -; rename it"
  [[ -f "$dir/evidence/$file" && ! -L "$dir/evidence/$file" && -s "$dir/evidence/$file" ]] ||
    die "the evidence file '$file' is missing, empty, or not a regular file (a link is refused)"
done <<<"$files"
[[ -n "$files" ]] || die "the run has no evidence file"
# What can fail on the run itself is checked here, before the push. A comment still too long is found after it.
summary="$(grep -m 1 'passed, ' "$dir/report.md" | tr -d '\r*' || true)" # the line is bold in report.md; the bold is put back after the escape

run="$(basename "$dir" | grep -oE '[0-9]{8}-[0-9]{6}$')" || die "the run directory has no date and time in its name"
folder="pr-$pr/${commit:0:7}-$run"

lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; } # bash 3.2 has no ${1,,}
is_image() { case "$(lower "$1")" in *.png | *.jpg | *.jpeg | *.gif | *.webp) return 0 ;; *) return 1 ;; esac; }
is_text() { case "$(lower "$1")" in *.txt | *.json | *.csv | *.log | *.md | *.xml | *.yml | *.yaml | *.html) return 0 ;; *) return 1 ;; esac; }

if [[ "$command" == plan ]]; then
  echo "repository=$name"
  echo "visibility=$visibility"
  echo "pr=$pr ($state)"
  [[ "$head" == "$commit" ]] || echo "head=$head, not the tested commit $commit"
  echo "folder=$branch:$folder"
  echo "files:"
  while IFS= read -r file; do
    printf '  %s (%s bytes)\n' "$(native "$dir/evidence/$file")" "$(wc -c < "$dir/evidence/$file" | tr -d ' ')"
  done <<<"$files"
  exit 0
fi
[[ "$state" == OPEN ]] || die "pull request #$pr is $state, not OPEN; nothing was published"

# A commit on top of the branch, built with an index of its own.
index="$dir/evidence.index"
sha=""
for attempt in 1 2 3; do
  rm -f "$index"
  parent=""
  remote_line="$(git ls-remote origin "refs/heads/$branch")" || die "cannot reach 'origin'"
  if [[ -n "$remote_line" ]]; then
    parent="${remote_line%%[[:space:]]*}"
    git fetch -q origin "refs/heads/$branch" || die "cannot fetch '$branch'"
    GIT_INDEX_FILE="$index" git read-tree "$parent"
  fi
  while IFS= read -r file; do
    blob="$(git hash-object -w --no-filters "$dir/evidence/$file")"
    GIT_INDEX_FILE="$index" git update-index --add --cacheinfo "100644,$blob,$folder/$file"
  done <<<"$files"
  tree="$(GIT_INDEX_FILE="$index" git write-tree)"
  new="$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "qa: evidence of pull request $pr at ${commit:0:7}")"
  if git push -q origin "$new:refs/heads/$branch"; then sha="$new"; break; fi
  echo "qa-feature: the push of '$branch' failed, attempt $attempt of 3" >&2
done
rm -f "$index"
[[ -n "$sha" ]] || die "cannot push '$branch'; nothing was commented"

# Text from the run, inside a comment: no HTML of its own, and nobody gets notified.
plain() { sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g; s/@/@<!-- -->/g'; }
# Text the app under test showed: Markdown is escaped too, so it cannot become a link or an image.
md() { sed 's/[][\\`*_(){}#+!|~.-]/\\&/g' | plain; }
link() {
  local path="$folder/$1"
  path="${path//%/%25}"; path="${path// /%20}"; path="${path//#/%23}"
  path="${path//\?/%3F}"; path="${path//(/%28}"; path="${path//)/%29}"
  echo "$url/blob/$sha/$path?raw=true"
}
proof() { # <file> <inline text: yes|no>
  if is_image "$1"; then
    printf '![%s](%s)\n\n' "$(plain <<<"$1" | tr -d '[]')" "$(link "$1")"
  elif [[ "$2" == yes ]] && is_text "$1"; then
    printf '<details><summary><a href="%s">%s</a></summary>\n\n~~~~~~\n' "$(link "$1")" "$(plain <<<"$1")"
    head -c "$inline_limit" "$dir/evidence/$1" | tr -d '\r' | sed 's/^ \{0,3\}~~~~~~/    &/'
    printf '\n~~~~~~\n'
    [[ "$(wc -c < "$dir/evidence/$1")" -le "$inline_limit" ]] || printf '\nCut short: the link has the whole file.\n'
    printf '\n</details>\n\n'
  else
    printf '[%s](%s)\n\n' "$(plain <<<"$1" | tr -d '[]')" "$(link "$1")"
  fi
}
block() { # <case> <outcome> <inline text>
  local title saw note file
  title="$(tr -d '\r' < "$dir/cases.md" | sed -n "s/^### $1: *//p" | md)"
  saw="$(field results.tsv "$1" 4 | md)"
  note="$(field review.tsv "$1" 3 | md)"
  printf '#### %s: %s (%s)\n\n%s\n\n' "$1" "$title" "$2" "$saw"
  [[ -z "$note" ]] || printf '**Review:** %s\n\n' "$note"
  while IFS= read -r file; do
    [[ -z "$file" ]] || proof "$file" "$3"
  done < <(evidence_of "$1")
}
comment() { # <inline text>
  local id outcome open="" passed="" count=0
  for id in $ids; do
    case "$(field results.tsv "$id" 2):$(field review.tsv "$id" 2)" in
      pass:confirmed) passed+="$(block "$id" Pass "$1")"$'\n\n'; count=$((count + 1)); continue ;;
      fail:confirmed) outcome="**FAIL**" ;;
      pass:unproven) outcome="Unproven" ;;
      fail:not-reproduced) outcome="Failed once, not reproduced" ;;
      *) outcome="Not run" ;;
    esac
    open+="$(block "$id" "$outcome" "$1")"$'\n\n'
  done
  printf '## QA run: %s\n\n' "$(basename "$(fact cases)" .md | md)"
  if [[ -n "$summary" ]]; then printf '**%s**\n' "$(md <<<"$summary")"; else printf '\n'; fi
  printf '\n- Commit: %s\n' "$tick$commit$tick"
  [[ "$head" == "$commit" ]] || printf -- '- The head of this pull request was %s, not the tested commit.\n' "$tick$head$tick"
  [[ "$(fact checkout)" == clean ]] || printf -- '- The checkout had uncommitted changes, so this is not exactly that commit.\n'
  printf '\n'
  [[ -z "$open" ]] || printf '### To look at\n\n%s' "$open"
  [[ "$count" -eq 0 ]] || printf '<details><summary>Passed: %s</summary>\n\n%s</details>\n' "$count" "$passed"
}

body="$dir/comment.md"
comment yes > "$body"
[[ "$(wc -c < "$body")" -le "$limit" ]] || comment no > "$body"
[[ "$(wc -c < "$body")" -le "$limit" ]] || die "the comment is too long; the files are in '$branch' under $folder"
posted="$(gh pr comment "$pr" -R "$url" --body-file "$(native "$body")")" ||
  die "the files are in '$branch' under $folder, but the comment failed; run 'publish' again"
posted="$(tr -d '\r' <<<"$posted" | tail -n 1)"
echo "$posted" > "$dir/published"
echo "comment=$posted"

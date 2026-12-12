#!/usr/bin/env bash
# Opens and closes a run of test cases. The report comes from the recorded
# results, so a case cannot change or disappear on the way.
#
#   qa-run.sh start [--approved] <cases.md> <output-parent-dir>
#   qa-run.sh finish <run-dir>
#
# The run directory has:
#
#   facts        key=value lines
#   cases.md     the cases as they were approved
#   app/         data of the app, for the driver
#   evidence/    screenshots and files that prove each result
#   results.tsv  written by the runner: case, pass|fail|not-run, evidence, what it saw
#   review.tsv   written by the main session: case, verdict, note
#   report.md    written by "finish"
set -euo pipefail

die() { echo "qa-feature: $*" >&2; exit 1; }
if command -v cygpath >/dev/null; then native() { cygpath -m "$1"; }; else native() { echo "$1"; }; fi
# By content, without the line endings a checkout may change.
hash_of() { tr -d '\r' < "$1" | git hash-object --stdin; }
case_ids() { tr -d '\r' < "$1" | sed -n 's/^### \(C[0-9][0-9]*\):.*/\1/p'; }

start() {
  local approved=no cases parent
  if [[ "${1:-}" == --approved ]]; then approved=yes; shift; fi
  cases="${1:-}"; parent="${2:-}"
  [[ -f "$cases" ]] || die "there is no file '$cases'"
  [[ -n "$parent" ]] || die "the second argument must be an output directory"

  local ids repeated
  ids="$(case_ids "$cases")"
  [[ -n "$ids" ]] || die "'$cases' has no cases; each one starts with '### C<number>: <title>'"
  repeated="$(sort <<<"$ids" | uniq -d | tr '\n' ' ')"
  [[ -z "$repeated" ]] || die "repeated cases: $repeated"

  if [[ "$approved" == no ]]; then
    if ! git ls-files --error-unmatch "$cases" >/dev/null 2>&1 || ! git diff --quiet HEAD -- "$cases"; then
      die "these cases are new or changed; show them to the user, and pass --approved only after a yes"
    fi
  fi

  local root cases_path checkout=clean dir
  root="$(git rev-parse --show-toplevel)"
  cases_path="$(cd "$(dirname "$cases")" && pwd)/$(basename "$cases")"
  # The cases file itself does not count: it may be new.
  [[ -z "$(git status --porcelain -- ":/" ":(exclude)$cases")" ]] || checkout=modified

  mkdir -p "$parent"
  dir="$(cd "$parent" && pwd)/qa-$(basename "$cases" .md)-$(date +%Y%m%d-%H%M%S)"
  mkdir "$dir" "$dir/app" "$dir/evidence"
  tr -d '\r' < "$cases" > "$dir/cases.md"
  : > "$dir/results.tsv"
  cat > "$dir/facts" <<FACTS
repository=$(native "$root")
commit=$(git rev-parse HEAD)
checkout=$checkout
cases=$(native "$cases_path")
cases_hash=$(hash_of "$cases")
total=$(wc -l <<<"$ids" | tr -d ' ')
FACTS
  echo "dir=$(native "$dir")"
  cat "$dir/facts"
}

finish() {
  local dir="${1:-}"
  [[ -f "$dir/facts" ]] || die "no facts file in '$dir'"
  fact() { sed -n "s/^$1=//p" "$dir/facts" | head -n 1; }

  local cases commit
  cases="$(fact cases)"; commit="$(fact commit)"
  [[ -f "$cases" && "$(hash_of "$cases")" == "$(fact cases_hash)" ]] || die "'$cases' changed during the run; start again"
  [[ "$(hash_of "$dir/cases.md")" == "$(fact cases_hash)" ]] || die "the copy of the cases changed during the run; start again"
  [[ "$(git -C "$(fact repository)" rev-parse HEAD)" == "$commit" ]] || die "the checkout moved to another commit during the run; start again"
  [[ -f "$dir/review.tsv" ]] || die "there is no review.tsv; check each result first"

  local ids id line result evidence saw verdict note file rows=""
  local passed=0 failed=0 unclear=0 not_run=0
  ids="$(case_ids "$dir/cases.md")"
  for file in results.tsv review.tsv; do
    while IFS=$'\t' read -r id _; do
      [[ -z "$id" ]] || grep -qxF "$id" <<<"$ids" || die "$file has '$id', which is not one of the cases"
    done < <(tr -d '\r' < "$dir/$file")
  done

  # The one line of a case in a file; anything else is an error.
  only() {
    local found
    found="$(tr -d '\r' < "$dir/$1" | awk -F'\t' -v id="$2" '$1 == id')"
    [[ -n "$found" ]] || die "$2 has no line in $1"
    [[ "$(wc -l <<<"$found")" -eq 1 ]] || die "$2 has more than one line in $1"
    printf '%s\n' "$found"
  }

  while IFS= read -r id; do
    line="$(only results.tsv "$id")"; IFS=$'\t' read -r _ result evidence saw <<<"$line"
    line="$(only review.tsv "$id")"; IFS=$'\t' read -r _ verdict note <<<"$line"
    [[ -n "$saw" ]] || die "$id does not say what was seen"
    case "$result:$verdict" in
      pass:confirmed) passed=$((passed + 1)); outcome="Pass" ;;
      fail:confirmed) failed=$((failed + 1)); outcome="**FAIL**" ;;
      pass:unproven) unclear=$((unclear + 1)); outcome="Unproven" ;;
      fail:not-reproduced) unclear=$((unclear + 1)); outcome="Failed once, not reproduced" ;;
      not-run:confirmed) not_run=$((not_run + 1)); outcome="Not run" ;;
      *) die "$id: '$result' with '$verdict' is not a valid pair" ;;
    esac
    if [[ "$result" != not-run ]]; then
      [[ -n "$evidence" && "$evidence" != - ]] || die "$id has no evidence"
      while IFS= read -r file; do
        [[ "$file" != */* && -s "$dir/evidence/$file" ]] || die "$id: there is no evidence file '$file'"
      done < <(tr ',' '\n' <<<"$evidence" | sed 's/^ *//; s/ *$//')
    fi
    title="$(tr -d '\r' < "$dir/cases.md" | sed -n "s/^### $id: *//p")"
    rows+="| $id | ${title//|/\\|} | $outcome | ${saw//|/\\|}${note:+ **Review:** ${note//|/\\|}} | ${evidence//|/\\|} |"$'\n'
  done <<<"$ids"

  {
    echo "# QA run: $(basename "$cases" .md)"
    echo
    echo "**$passed passed, $failed failed, $unclear unclear, $not_run not run**, of $(fact total) cases."
    echo
    echo "- Commit: \`$commit\`"
    [[ "$(fact checkout)" == clean ]] || echo "- The checkout had uncommitted changes, so this is not exactly that commit."
    echo "- Evidence: \`$(native "$dir")/evidence\`"
    echo
    echo "| Case | What it proves | Result | What was seen | Evidence |"
    echo "|---|---|---|---|---|"
    printf '%s' "$rows"
  } > "$dir/report.md"
  cat "$dir/report.md"
}

command="${1:-}"; shift || true
case "$command" in
  start) start "$@" ;;
  finish) finish "$@" ;;
  *) die "use 'start' or 'finish'" ;;
esac

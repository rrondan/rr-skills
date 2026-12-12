#!/usr/bin/env bash
# Runs the lines of <audit-dir>/commands.txt on the local checkout and records
# the result in the facts. The result comes from the exit codes and nothing else.
#
#   run-verification.sh [--author-approved] <audit-dir> [tools-dir]
#
# --author-approved  the user said yes to running code of another author
# tools-dir          a directory to add to PATH, for a tool that is not on it
#
# Run it inside the repository. Exit code: 0 passed, 1 refused, 2 a command failed.
set -uo pipefail

die() { echo "audit-pr: $*" >&2; exit 1; }
# By content: a file whose only change is its line endings does not count.
clean() { git diff --quiet HEAD 2>/dev/null && [[ -z "$(git ls-files --others --exclude-standard)" ]]; }

approved=no
if [[ "${1:-}" == --author-approved ]]; then approved=yes; shift; fi
[[ -f "${1:-}/facts" ]] || die "no facts file in '${1:-}'"
dir="$(cd "$1" && pwd)"
if [[ -n "${2:-}" ]]; then PATH="$(cd "$2" && pwd):$PATH" || die "no directory '$2'"; fi

fact() { sed -n "s/^$1=//p" "$dir/facts" | head -n 1; }
case "$(fact tests)" in
  local) ;;
  ask) [[ "$approved" == yes ]] || die "the author is $(fact author), not you: ask the user first" ;;
  *) die "nothing may be run locally (tests=$(fact tests))" ;;
esac
[[ -s "$dir/commands.txt" ]] || die "no commands.txt in '$dir'"
cd "$(git rev-parse --show-toplevel)" || exit 1
# fix-pr checks its own commits, so it declares "head=current".
[[ "$(fact head)" == current || "$(git rev-parse HEAD)" == "$(fact head)" ]] ||
  die "the local checkout is no longer the audited commit"
clean || die "the local checkout has uncommitted changes"

result=passed
: > "$dir/local-run.log"
printf '| Command | Exit code |\n|---|---|\n' > "$dir/local-run.md"
while IFS= read -r line || [[ -n "$line" ]]; do
  line="${line%$'\r'}"
  [[ -n "$line" ]] || continue
  # Bash on Windows finds tool.exe by its bare name, but not tool.bat.
  tool="${line%% *}"
  run="$line"
  if ! command -v "$tool" >/dev/null && command -v "$tool.bat" >/dev/null; then run="$tool.bat${line#"$tool"}"; fi
  echo "\$ $line" | tee -a "$dir/local-run.log"
  bash -c "$run" < /dev/null >> "$dir/local-run.log" 2>&1
  code=$?
  echo "exit $code" | tee -a "$dir/local-run.log"
  # shellcheck disable=SC2016 # the backquotes are Markdown
  printf '| `%s` | %s |\n' "${line//|/\\|}" "$code" >> "$dir/local-run.md"
  [[ "$code" -eq 0 ]] || result=failed
done < "$dir/commands.txt"

sed -i.bak '/^local_run=/d' "$dir/facts" && rm -f "$dir/facts.bak"
echo "local_run=$result" | tee -a "$dir/facts"
echo "ran on $(git rev-parse HEAD)"
[[ "$result" == passed ]] || exit 2

#!/usr/bin/env bash
# Prints the note the last rr-dev skill left in this folder, so that a new session, or one after
# /clear, knows where the work stands. What it prints is added to the session's context.
set -u

note="${CLAUDE_PROJECT_DIR:-.}/.rr/handoff.md"
[ -f "$note" ] || exit 0

when=$(date -r "$note" '+%Y-%m-%d %H:%M' 2>/dev/null || echo 'unknown time')
printf 'Note left by the last rr-dev skill run in this folder, at %s.\n' "$when"
printf 'It is a pointer, not the state: where git or GitHub say otherwise, they are right.\n\n'
# A note is 15 lines at most; the cap only guards against a broken one.
head -c 4000 "$note"
exit 0

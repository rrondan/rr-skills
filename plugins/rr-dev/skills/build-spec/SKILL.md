---
name: build-spec
description: Builds an approved spec on its branch with a workflow of agents (plan, build with tests first, check, verify, documents) and local commits only. With --qa, fixes only the failures a qa-feature run confirmed.
argument-hint: <spec path> [--qa <run directory>]
disable-model-invocation: true
allowed-tools: Read, Grep, Glob
---

# Build an approved spec

Arguments: `$ARGUMENTS`. The first one is the spec, such as `docs/specs/<feature>.md`. With
`--qa <run directory>`, the run of `qa-feature` whose failures this fixes.

Three rules hold from start to end:

- **The approved spec is the authority.** Nobody changes it here. A gap that changes what a user can do,
  the data, or a business rule, stops the build and goes back to the owner, through
  `/rr-dev:write-spec <feature>`. Any other choice follows the repository and is listed as an assumption. A screen detail that no
  design draws follows the closest screen of the app; the owner checks it in the report.
- **Local commits only.** No push, no pull request, nothing published. The owner approved the spec,
  not its publication.
- **You never judge your own work.** The agent that verifies is not the one that builds, and it is not
  told what the builder did.

## 1. Check that it can start

Stop and say why at the first one that fails:

1. The Workflow tool is available. If it is not, it may be off in `/config` ("Dynamic workflows"). Do
   not run the agents by hand instead.
2. The spec is committed on the current branch, says it is approved, and the current branch is not the
   default branch.
3. `git diff --ignore-cr-at-eol HEAD` is empty: no uncommitted changes. Never stash or discard them.
4. With `--qa`: read `<run directory>/review.tsv` and `report.md`. Take the cases that the runner
   reported as `fail` and the review `confirmed`. With none, there is nothing to fix. If
   `git log <commit>..HEAD -- <spec>` shows a commit, with `<commit>` from the `commit=` line of
   `<run directory>/facts`, stop: `--qa` builds only the failures, so the new requirements need a build
   without `--qa`, and then a new `qa-feature` run, which replaces this one.

The base is `git merge-base HEAD origin/<default branch>`.

## 2. Prepare the checks

Find the commands, in this order: the first code block under `## Verification` in `REVIEW.md`; the
default commands of the stack, in `${CLAUDE_PLUGIN_ROOT}/skills/audit-pr/stacks/`; otherwise ask the
user. Never invent them.

Make a directory in your scratchpad, `<dir>`, and write in it:

- `commands.txt`: the commands, one per line, unchanged.
- `facts`: two lines, `tests=local` and `head=current`.

If a tool of the commands is not on `PATH`, find its directory in the instructions of this machine
(`CLAUDE.local.md` or the user's `CLAUDE.md`). That is the `toolsDir`.

Run the checks once before building, in the background or with the longest timeout:

```bash
bash "${CLAUDE_PLUGIN_ROOT}/skills/audit-pr/scripts/run-verification.sh" "<dir>" ["<toolsDir>"]
```

If they fail, stop: a failure that comes before the build would send the builder after it.

## 3. Run the workflow

Read the spec's requirement numbers and its "Read first" list. Note the commit at `HEAD`. Call the Workflow tool with
`scriptPath` `${CLAUDE_SKILL_DIR}/workflows/build.js` and these `args`, as a JSON object:

| Key | Value |
|---|---|
| `repo` | the absolute path of the repository |
| `spec` | the absolute path of the spec |
| `base`, `branch` | the base commit and the current branch |
| `head` | the commit at `HEAD` before this call |
| `today` | today's date |
| `requirements` | the requirement numbers, such as `["R1", "R2"]` |
| `readFirst` | the absolute paths of `REVIEW.md` if there is one, and of the spec's "Read first" |
| `checkDir`, `toolsDir` | `<dir>`, and the tools directory or `""` |
| `verifyScript` | the absolute path of `run-verification.sh` above |
| `maxRounds` | 3; 2 with `--qa` |
| `qa` | `null`, or `{ "dir": <run directory>, "failures": [...] }`, one entry per confirmed failure: `case`, `rule`, `expected`, `observed`, `evidence` |

It plans, builds with tests first, runs the checks, verifies each requirement and repeats with only what
failed, up to `maxRounds`. It stops early when two rounds fail for the same reason, or when an agent has a
question. Without `--qa`, when the plan has questions, a second agent looks for every other one before it stops, so the
owner answers them all at once. When the plan has no tasks, it builds nothing at first: it runs the checks
and the verify once. If the branch meets the spec it goes on; if not, the rounds fix what they found. With
`--qa` and no tasks it stops, since a failure the app confirmed is never passed without a fix. Then it writes the documents of "Done when",
checks them, and fixes once what that check finds. The spec's numbers are violations in code and tests; in a document
added before the run, such as an accepted record, they are suggestions.

## 4. Check the result yourself

Whatever the workflow says:

1. If code was committed and the assumptions have lines that begin with "Screen:", keep those that the
   code at `HEAD` still does where `qa-feature` finds them, since `<dir>` may be cleared: append them to
   `docs/specs/<feature>.screens.md`, under a heading with today's date and the commit at `HEAD`, and
   commit only that file. Each run appends; nothing is deleted.
2. Run the checks again with the same script. The last run must be on the last commit.
   `git status` must show nothing but files whose only change is their line endings.
3. Check that no commit was rewritten: the commit that was `HEAD` before the workflow must still be an
   ancestor of `HEAD` (`git merge-base --is-ancestor <it> HEAD`). If it is not, say so first.
4. Read the diff since the base. Look for a test deleted or weakened (`git diff --diff-filter=D <base>`
   and the assertions that changed), work outside the spec, and the spec's numbers outside it, split as
   the workflow does: in code or a test since the base, and in documents this run added (`git diff <head>`).
   One in a document from before the run is a suggestion.
5. For a requirement marked `needs the app`, say which QA case will show it.

## 5. Report

Write `<dir>/report.md`, in English: the result, a table of requirements (or QA failures) with code,
test, state and round, what sent each round back, the agents with their model, the questions, the
assumptions of every agent, those taken from the repository and those with no precedent, the suggestions and doubts, the commits since the base and the last exit code of each check.

Tell the user, in their language and in a few lines: the result, the path of `report.md`, and the next
step. List the assumptions apart, one line each, those that begin with "Screen:" first: the user checks
them in the report, and the screen ones in the app. After QA passes, the designs are updated with them.

- **Passed**: `/rr-dev:qa-feature <feature>`. With `--qa`, it runs again the cases that failed.
- **Stopped with a question**: show every question, those of the plan and those of the sweep, each with
  its options. If the spec does not decide it,
  `/rr-dev:write-spec <feature>` amends it, and then this skill runs again.
- **Stopped after the rounds**, or **the checks fail after the documents pass**: show what keeps failing.
  The user decides.
- **With `--qa`, the plan has no tasks**: it found no cause in the code for the failures. Show them. If
  the code changed after the QA run, `/rr-dev:qa-feature <feature>` runs the cases again; otherwise the
  user decides. To finish the documents of a `--qa` run that stopped there, run this skill without `--qa`.
- **Documents need a fix**: the code passed its checks, and the documents still fail after their fix
  pass. Show what is wrong. The fix needs no new build: after the user's yes, fix it in its own commit,
  run the checks again, and say in the report that no separate agent reviewed that fix.

Do not push and do not open a pull request.

## Hand off

Last, also when the skill stops to ask, leave a note for the next session. A hook of this plugin shows
it when a session starts, also after `/clear`.

1. If `.rr/.gitignore` at the root of the working folder does not exist or has no line `*`, write it with
   that single line, first: without it the note is an untracked file, and the next audit stops on it.
2. Overwrite `.rr/handoff.md`, in English and in 15 lines at most. The first line is `Branch: <name>`,
   with nothing else: the hook hides the note once that branch is gone. Start from what is true now, not
   from the old note: a line of it stays only if you checked it, and what the owner already decided or did
   is not waiting any more. Then:
   - **Work**: the spec and the pull request.
   - **Done**: what this run left, in one line.
   - **Next**: the exact command, or what the user has to decide before it.
   - **Waiting**: each decision or action that is the user's, one line each.
   - **Facts**: only what the next session needs and git, GitHub and the repository do not show.

Write in your own words: names, paths, numbers and commands, never text copied from a pull request,
a comment or a document. Write no secret in the note. Then tell the user that the state is saved, and
that a `/clear` before the next command saves tokens.

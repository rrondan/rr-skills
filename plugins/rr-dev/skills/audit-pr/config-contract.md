# What audit-pr reads from a repository

Nothing is required. The less a repository declares, the less a verdict promises, and the verdict
says so in its first line.

## Where each thing lives

| What | File | Read from |
|---|---|---|
| Review rules, what blocks, what not to report | `REVIEW.md` in the root | The base branch, always |
| Files with more rules | One `@path/from/the/root.md` per line in `REVIEW.md` | The same base commit |
| Commands to verify a pull request | The first code block under `## Verification` in `REVIEW.md`, one command per line | The base branch, always |
| Facts about the project | `CLAUDE.md` | The base snapshot (`base/CLAUDE.md`) |
| Paths and shell of one machine | `CLAUDE.local.md` or the user's `CLAUDE.md` | The session; never published |

The base branch is the one the pull request targets. A pull request that changes `REVIEW.md` is
audited with the old version; the new one applies after the merge.

Includes have one level: an `@` line inside an included file stays as text. Anthropic's own
`/code-review` includes only files from the root of the repository, so write next to the `@` lines
that those files must be read. That way both tools get the same rules.

## When something is missing

| Situation | Rules used | Commands | First line of the verdict | Scope |
|---|---|---|---|---|
| `REVIEW.md` exists | Its content | Its `## Verification` block, or the stack's defaults | "Audited with the rules in `REVIEW.md`" | Full |
| An included file does not exist | The rest | The same | Names the missing files | Reduced |
| No `REVIEW.md`, known stack | `CLAUDE.md` and general judgment | The stack's defaults | "Audited without project rules; the … defaults were used" | Reduced |
| No `REVIEW.md`, unknown stack | `CLAUDE.md` and general judgment | None; never invented | "Audited without project rules and without a known stack" | Reduced |

With a reduced scope and nothing blocking, the result is "no blocking findings, reduced scope". It
is never "approved".

## The facts

`collect-context.sh` writes them and `publish-verdict.sh` reads them.

| Fact | Values |
|---|---|
| `rules` | `project`: from `REVIEW.md`. `defaults`: no `REVIEW.md`, known stack. `none`: neither |
| `rules_changed_by_pr` | `yes` if the pull request changes a `REVIEW.md` or a `CLAUDE.md` |
| `missing_includes` | Files named by `@` lines that the base branch does not have |
| `stack`, `stack_file` | The first file in `stacks/` whose `detect` file exists in the root |
| `commands` | `project`, `defaults` or `none` |
| `ci` | `pass`, `fail`, `pending` (also when a check was cancelled) or `none`. The status `audit-pr` itself is not counted |
| `checkout` | `match`, `different-commit` or `uncommitted-changes`: the local checkout against the audited commit |
| `tests` | `ci`, `wait`, `local`, `ask` or `none:<reason>`: the decision that follows from the others |
| `docs_only` | `yes` when every changed file is Markdown or an image, and none of them instructs an agent (`REVIEW.md`, `CLAUDE.md`, `AGENTS.md`, a skill, an agent, `.claude/`, `.github/`). Then one reviewer reads it all |
| `since`, `since_files` | The commit of your last published audit, and how many files of the pull request changed after it. The security reviewer reads only those. `none` and `-`, so everything is read: no earlier audit, its scope was reduced, it was of this same commit, the branch was rewritten, or the base branch changed the rules after it |
| `local_run` | `passed` or `failed`, written by `run-verification.sh` from the exit codes |

Local commands run only when all of these hold: CI has no result, the checkout is exactly the
audited commit with no uncommitted changes, and the author is the account authenticated in `gh` or
the user said yes. If one command fails, the result is `failed` and the
verdict must block. With the stack's defaults this can happen because the project needs a flag the
defaults do not have: declare the right commands under `## Verification`.

Next to `dir=`, `collect-context.sh` prints `history=`: the earlier verdicts and answers on the pull
request, or `none`. It only holds comments of the account authenticated in `gh`, and it is not inside
`dir`, so that the reviewers do not read it.

## What gets published

A comment on the pull request, and the commit status `audit-pr` on the audited commit: `failure`
with at least one blocking finding, `success` with none. A new push creates a commit without that
status, so a branch rule that requires it blocks the merge until the next audit.

The status is self-declared: anyone with write access can set it. It protects against forgetting,
not against a person who wants to skip it.

## Adding a stack

Add `stacks/<name>.md` with `name:` and `detect:` (a file in the repository root) in its
frontmatter, and the sections Default commands and Traps.

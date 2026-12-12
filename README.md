# rr-skills

A personal marketplace of [Claude Code](https://code.claude.com/docs) skills. It has one plugin,
`rr-dev`, with three skills.

## `/rr-dev:audit-pr <PR number>`

Audits a pull request and publishes the verdict as a comment and as the commit status `audit-pr`.
Require that status in the branch rules and a pull request cannot be merged without an audit of its
last commit, even by its own author.

- **Exact commit.** Everything is read from a snapshot of the head of the pull request. A new push
  needs a new audit.
- **Your rules, from the base branch.** `REVIEW.md` is never read from the pull request, so a pull
  request cannot rewrite the rules it is judged by.
- **CI first.** Tests run locally only when CI has no result, and only on your own pull requests
  unless you say yes.
- **Two read-only reviewers and a tech lead** that verifies each blocking claim before it counts.
- **It does not repeat itself.** A suggestion you already answered stays out unless its code changed. An
  answer never closes a blocking finding.
- **Honest limits.** The verdict says what was not read, not run and not verified.

`--dry-run` prints the verdict instead of publishing it.

The status is self-declared. It keeps you from forgetting the audit; it does not stop someone with
write access from setting it by hand.

## `/rr-dev:fix-pr <PR number>`

Reads the verdict of the last commit of your own pull request and works through it: checks that each
finding is real, shows you a plan, fixes what you choose with a test first and one commit per finding,
runs the verification commands, and answers in the pull request.

- **It asks twice:** before changing files and before publishing anything.
- **It does not stretch a pull request that passed.** With nothing blocking, it recommends merging first
  and fixing the suggestions later.
- **It never approves itself.** The push leaves the pull request without an audit until you run
  `audit-pr` again.
- `--new-branch` puts the fixes on a new branch from the default branch, for a pull request that is
  closed or will not be merged.

## `/rr-dev:qa-feature <feature>`

Tests a feature in the real app, against the business rules of the project. It writes the cases in
`docs/qa/<feature>.md`, waits for you to approve them, runs them and reports what passes and what
fails, with a screenshot or a file for each one.

- **The rules decide, not the code.** Each case names the rule it comes from, with exact results.
- **A separate agent runs them.** It is told not to read the code, and a script refuses the report if
  a case changed, has no result or has no evidence.
- **It only reports.** It fixes nothing, publishes nothing and does not block a merge.

The project needs its own skill to drive the app on throwaway data, `.claude/skills/verify/SKILL.md`.
Without it, this one stops.

## Install

Needs `git`, [`gh`](https://cli.github.com) with a session, and Bash (Git Bash on Windows).

```bash
claude plugin marketplace add rrondan/rr-skills
claude plugin install rr-dev@rr-skills
```

## Set up a repository

1. Copy [`examples/REVIEW.md`](examples/REVIEW.md) to its root, edit it and merge it.
2. Run the skill once on a pull request, so that GitHub knows the status.
3. Require the status `audit-pr` on the default branch. On private repositories this needs a paid
   GitHub plan; without one the status is only a notice.

Without a `REVIEW.md` the skill still works, with a reduced scope that it declares. The details are
in [`config-contract.md`](plugins/rr-dev/skills/audit-pr/config-contract.md).

## Develop

Add the marketplace from your clone, and edits load with `/reload-plugins`:

```bash
claude plugin marketplace add ./rr-skills
claude plugin validate --strict ./rr-skills
```

Raise `version` in `plugins/rr-dev/.claude-plugin/plugin.json` on every release. Copies installed
from GitHub do not update without it.

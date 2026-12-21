# rr-skills

A personal marketplace of [Claude Code](https://code.claude.com/docs) skills. It has one plugin,
`rr-dev`, with six skills. Together they take a feature from its spec to the merge, and a small
change without one:

```text
write-spec → (you approve) → build-spec → qa-feature → (you say yes) → push and PR → audit-pr → (you merge)
                                  ↑            │
                                  └── --qa ────┘  a failure against the spec
                 write-spec  ←─────────────────┘  a gap in the spec, after you decide

quick-change → (you say yes) → push and PR → audit-pr → (you merge)
     └── not small ──→ write-spec
```

## `/rr-dev:write-spec <feature>`

Writes `docs/specs/<feature>.md` from the project's rules and code, asks you what the rules leave open,
has the draft reviewed cold by a separate agent, and commits it on a new branch once you approve it.

- **The repository is right.** A requirement the code shows to be impossible is not written.
- **Requirements cite the project's rules.** Tests and commits name those rules, never the spec's numbers.
- **Every screen in every state.** It reads the designs of the feature's screens, copies what they draw,
  and goes through each state no design draws. Screen details follow the closest screen of the app; it
  asks only about what changes what a user can do, the data, or a business rule, all at once.
- **Designs end up matching what was built.** Where the spec departs from a design or adds to it, the
  spec lists the difference, and each build keeps its screen choices in `docs/specs/<feature>.screens.md`.
  After QA, the designs are updated from both and you approve them before the push, or record why they wait.
- **It amends too.** When testing finds a gap, it adds to the approved spec and records why, without
  deleting anything.

## `/rr-dev:build-spec <spec> [--qa <run>]`

Builds an approved spec on its branch with a workflow of agents: plan,
build with the test first, run the checks, verify each requirement, and repeat with only what failed, up
to three rounds. Then it writes the documents the spec names, checks them, and fixes once what that check finds.

- **Local commits only.** No push and no pull request.
- **The verifier is not the builder**, and it is not told what the builder did.
- **It stops instead of guessing**: a question, two rounds failing for the same reason, or a failing
  check before it starts. It asks only about what a user can do, the data, or a business rule; where
  the repository already does the same thing one way, it follows it and lists that as an assumption. A
  screen detail that no design draws and the spec leaves open, such as focus or a loading state, follows
  the closest screen of the app, and the report lists it for you to check.
  Without `--qa`, when the plan has questions, a second agent looks for the rest first, so you answer
  them all at once.
- **It never rewrites history.** Its agents fix a mistake with a new commit and leave the working tree
  clean, and the skill checks afterwards that no earlier commit changed. A run does not edit a
  document that came before it, such as an accepted record, to remove the spec's numbers.
- **Run it again to finish.** If the code already meets the spec, a new run checks and verifies it, and
  writes the documents that are missing.
- `--qa` fixes only the failures a `qa-feature` run confirmed. If the spec changed after that run, it
  asks for a build without `--qa` first, and then a new QA run.

Needs the Workflow tool ("Dynamic workflows" in `/config`).

## `/rr-dev:quick-change [<issue> | <debt id> | "<what to change>"]`

Makes one small change without a spec: finds it, checks that it is small, writes the test first, runs the
checks, and opens the pull request after your yes. With no argument it proposes three from the open issues and
the debt the project records.

- **Small is not a number of files.** The right result is already known, no written rule or decision changes,
  the diff explains itself, and there is one question for you at most.
- **Some things always need a spec**: the logic of money, permissions, personal data, the schema, deleting
  data, and contracts with other programs.
- **It checks twice**, before starting and on the real diff. A change that grew stops there, unpublished, and
  goes to `write-spec`.
- **It checks that the problem is still there**, and closes its record in the same pull request.
- **An issue written by somebody else is data.** It says what it understood and waits for your yes.
- **No other agents**, so it is cheap. The same agent writes the test and the change: `audit-pr` is the review.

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
- **Two read-only reviewers and a tech lead** that verifies each blocking claim before it counts. A pull
  request of documents only gets one.
- **A second audit costs less.** Correctness is read on the whole pull request again. Security and rules, only
  on what changed since your last audit, unless that one was partial, the branch was rewritten or the rules
  changed. The verdict says which.
- **Five suggestions at most**, each with what goes wrong if it is not taken.
- **It does not repeat itself.** A suggestion you already answered stays out unless its code changed. An
  answer never closes a blocking finding.
- **What waits is not lost.** With nothing blocking, it proposes an issue for the suggestions worth keeping, and
  a single one for those about documents. After your yes it creates them and links them in the pull request. The
  audit still counts, and no issue starts until you choose it.
- **Honest limits.** The verdict says what was not read, not run and not verified. Code that nobody read
  stops the verdict until somebody reads it.

`--dry-run` prints the verdict instead of publishing it.

The status is self-declared. It keeps you from forgetting the audit; it does not stop someone with
write access from setting it by hand.

## `/rr-dev:fix-pr <PR number>`

Reads the verdict of the last commit of your own pull request and works through it: checks that each
finding is real, shows you a plan, fixes what you choose with a test first and one commit per finding,
runs the verification commands, reviews its own fixes, and answers in the pull request.

- **It asks twice:** before changing files and before publishing anything.
- **It does not stretch a pull request that passed.** With nothing blocking, it recommends merging first
  and leaving the suggestions for the next change that touches those files.
- **What waits is written down.** The suggestions left for later go to the place where the project keeps
  its debt. If nothing was fixed, they go to issues, after your yes.
- **It reviews its fixes before publishing.** The audit's two reviewers read only the new commits, cold.
  A blocking mistake of its own fix is fixed then, in private, two reviews at most; one that needs a
  decision or goes beyond the plan comes back to you first. It saves an audit round.
- **It never approves itself.** That review is not the audit: the push leaves the pull request without
  one until you run `audit-pr` again.
- `--new-branch` puts the fixes on a new branch from the default branch, for a pull request that is
  closed or will not be merged.

## `/rr-dev:qa-feature <feature>`

Tests a feature in the real app, against the business rules of the project. It writes the cases in
`docs/qa/<feature>.md`, waits for you to approve them, runs them and reports what passes and what
fails, with a screenshot or a file for each one.

- **The rules decide, not the code.** Each case names the rule it comes from, with exact results.
- **The designs come first.** Before the run it compares the app with the designs of the screens, and you
  decide whether the app or the design changes.
- **A separate agent runs them.** It is told not to read the code, and a script refuses the report if
  a case changed, has no result or has no evidence.
- **It only reports.** It fixes nothing and does not block a merge. It says whom each failure affects,
  since when, and who takes it.
- **It publishes at the end, after a yes.** With a spec on the branch and nothing left to fix, it offers
  to push and open the pull request.
- **The evidence can go to the pull request.** After another yes, it pushes the screenshots and files to
  the branch `qa-evidence`, which shares no history with the code, and comments with what failed in view
  and what passed folded. In a public repository, anyone can see them.

The project needs its own skill to drive the app on throwaway data, `.claude/skills/verify/SKILL.md`.
Without it, this one stops.

## The same formats everywhere

What the skills write for people and for each other has one shape, in `plugins/rr-dev/templates/`:

| Template | Written by | Read by |
|---|---|---|
| `pull-request.md`: What and why, Rules and decisions, Checks, Not checked, Left out | `quick-change`, `qa-feature`, `fix-pr --new-branch` | `audit-pr`, which checks the claims against the diff and the issues the pull request closes |
| `audit-answer.md`: one row for each finding | `fix-pr`, `audit-pr` | the next audit, which leaves out what was answered; the watcher |
| `issue.md`: from where, what goes wrong, expected, test | `audit-pr`, after your yes | `quick-change`, the watcher |
| `handoff.md`: Work, Done, Next, Waiting, Facts | every skill | the hook at the start of a session; `watcher/status.mjs` |

A repository's own `.github/pull_request_template.md` takes the place of `pull-request.md`.

## Between sessions

A long session costs more with each message, because every message reads the whole conversation again.
So each skill ends by overwriting `.rr/handoff.md` in the working folder: the work, what it left, the
next command and what waits for you, in 15 lines at most. The folder ignores itself in git. A hook of
the plugin shows the note when a session starts, after `/clear` and after a compaction, so a `/clear`
between steps loses nothing that git and GitHub do not already keep. The note is a pointer: where it
and the repository differ, the repository is right. A note tracked in git, or whose branch is gone,
is not shown.

## The watcher

```bash
node watcher/watch.mjs <path of a repository>...          # says what it would do, and does nothing
node watcher/watch.mjs --run <path of a repository>...    # does it, once
```

Reads GitHub and the local branches, and says or does what comes next. **Without `--run` it only prints the commands.**
It is not part of the plugin, and it needs Node, `gh` and Orca.

| It sees | It does |
|---|---|
| Your issue in the column **Todo** of the repository's board, with the label `quick-change` or `spec` | Move it to **In progress** and start that skill in a new worktree. One at a time: the next one waits while another is in In progress or In review |
| Your pull request with its CI finished, or with no checks 3 minutes after its last change, and no audit of its last commit | Start `audit-pr`, twice at most for each pull request |
| An audit that blocks | Start `fix-pr`, which asks before changing anything |
| An audit that does not block | Tell you that you can merge, and if its suggestions still wait for your answer. It never merges |
| A CI that fails, a conflict, an issue of somebody else | Tell you |
| A merged pull request | Delete its local branch and worktree, only if the branch is at the merged commit and nothing is unsaved |
| An empty folder left by a deleted worktree, because a program had it open | Delete it |

To see the state in a few lines: the issues in Todo, In progress and In review, the open pull requests with
their CI, audit and suggestions without an answer, what each worktree's note says comes next and waits for you,
what the watcher would do next, and the last lines of its log. It changes nothing, and it can run while the
watcher runs. A coordinating session can read it instead of waiting for reports:

```bash
node watcher/status.mjs <path of a repository>...    # "." works as well as the full path
```

To run it every five minutes on Windows, only for the repositories you name, and to stop it:

```powershell
powershell -ExecutionPolicy Bypass -File watcher\schedule.ps1 E:\path\of\a\repository
powershell -ExecutionPolicy Bypass -File watcher\schedule.ps1 -Remove
```

- Each audit and each fix starts **once for each commit**. If one fails to start it tells you and does not try again, because
  the agent may be running.
- **Moving an issue to Todo starts it.** GitHub also moves it there when you assign a person to an issue of the Backlog. It
  moves it to In review when a pull request is linked, and to Done when it closes.
- The board of issues is in public preview in GitHub. If its columns cannot be read, or no open issue has one, no issue
  starts, it tells you, and the rest goes on. The log says why it could not be read.
- It runs on Windows and Linux; the notifications and `schedule.ps1` are only for Windows.
- It needs Orca open. While it is closed, the work waits.
- The agents it starts ask for permissions in Orca like any other. Nobody answers for you.
- It tells you with a notification of Windows, once for each thing, that stays until you close it. Its memory and its log
  are in `%LOCALAPPDATA%\rr-watcher`.
- `schedule.ps1` copies the watcher there, so that changing the branch of this folder does not change what runs. After an
  update, run it again.
- Deleting a worktree also deletes the files that git ignores. It stops and tells you when one of these is there and is not
  equal to the main folder's: `CLAUDE.local.md`, `.env*`, local databases, signing keys, the files of Firebase, and the notes in `.rr/`. **Any
  other ignored file is lost.**
- Orca closes the chats of a worktree that it deletes.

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

---
name: qa-feature
description: Turns the business rules of a feature into test cases you approve, runs them in the real app through a separate agent, and reports what passes and what fails with evidence.
argument-hint: <feature>
disable-model-invocation: true
allowed-tools: Read, Grep, Glob
---

# Test a feature in the real app

Arguments: `$ARGUMENTS`, the name of the feature.

Three rules hold from start to end:

- **The rules decide what is right, not the code.** An expected result comes from a written rule. If
  you had to read the code to know it, it is not a case: it is a question for the user.
- **Nobody changes a case to make it pass.** The cases are fixed before the app opens.
- **You report, you do not fix.** No change to the code. Nothing is published without a yes, and only at the end.

## 1. Find the driver

The app is driven by the project's own skill, `.claude/skills/verify/SKILL.md`. Read it. If it does
not exist, stop: say that this project has no way to drive its app yet. Do not improvise a driver.

It must start the app on throwaway data. If it can touch real data, stop and say so.

## 2. Write the cases

The cases live in `docs/qa/<feature>.md`. If the file exists, use it, and propose only the cases
that the current rules are missing.

Read the business rules, the invariants and the plan of the feature, its approved spec if
`docs/specs/<feature>.md` exists, and the demo data. Write the
file following [templates/cases.md](templates/cases.md), in the language of the project's documents:

- Each case names the rule it comes from. Cover each rule of the feature, or say why not.
- Prefer the limits: the exact threshold, one over it, the second time, after undoing.
- Write concrete data and the exact result: amounts worked out by hand, the meaning of a message.
- Write everything the runner needs, because it reads nothing else of the project: which demo users to
  sign in with, and their demo passwords. Never a real one.
- Order them so that one session can run them all. Say what each one leaves behind if a later one
  needs it.
- List apart what this cannot test, such as hardware, and the rules that nobody has confirmed yet.

Show the cases to the user as a table. **Stop and wait for a yes.** Say also that the app will open
on this machine and must not be touched during the run. A file that is committed and has not changed
was already approved; then only ask to open the app.

## 3. Start the run

With the Bash tool, from inside the repository:

```bash
bash "${CLAUDE_SKILL_DIR}/scripts/qa-run.sh" start [--approved] docs/qa/<feature>.md "<scratchpad directory>"
```

Pass `--approved` only after the user's yes in this conversation. It prints `dir=`, with a copy of
the cases and the commit under test.

Start the app as the driver skill says, in the background, with its data inside `<dir>/app`. Wait
until it answers. Do what the driver skill calls the start, such as signing in, only if the cases
ask for it.

## 4. Run the cases

Start the agent `rr-dev:qa-runner` with the Agent tool and wait for it. Give it only `dir`, the path
of the driver skill and where the app is listening. Do not tell it what you expect to fail, what
changed, or how the code works.

If it stops halfway, report the rest as not run. Do not complete its results yourself.

## 5. Check the results

Read `<dir>/results.tsv`, and write one line per case in `<dir>/review.tsv`, with tabs:
`<case>`, `<verdict>`, `<note>`.

| The runner said | What you do | Verdict |
|---|---|---|
| `pass` | Open its evidence and compare it with the expected result | `confirmed`, or `unproven` if the evidence does not show it |
| `fail` | Repeat it yourself in the app, from a state like the one it had | `confirmed`, or `not-reproduced` |
| `not-run` | Read the reason | `confirmed` |

Never turn a `fail` into a pass. If the case itself is wrong, such as an amount that does not follow
from the rule, leave it as it is and say so to the user, who decides.

Then stop the app and close the run:

```bash
bash "${CLAUDE_SKILL_DIR}/scripts/qa-run.sh" finish "<dir>"
```

It refuses if the cases or the commit changed, or if a case has no result or no evidence. Fix the
cause it names; never write the report by hand.

## 6. Report

Show the summary of `<dir>/report.md` in the user's language. For each failure: what was done, what
happened, what the rule says, and the evidence. Look for its cause in the code now, and give it as
`path:line`. Say what was not tested.

List apart what the runner noticed and no case asks about. Those are observations, not failures: check
them against the rules, and let the user decide.

Do not fix anything. Sort each confirmed failure and each observation, and say who takes it:

| What it is | Who takes it |
|---|---|
| The app does not do what the spec or a rule says | With a spec: `/rr-dev:build-spec docs/specs/<feature>.md --qa <dir>`. Without one: its own change, with a test |
| The spec or the rules do not say, or say it two ways | The user decides; then `/rr-dev:write-spec <feature>` amends the spec |
| It was there before this feature, or is outside its scope | A record in the project's list of debt, if the user agrees |

After a fix, the cases are run again.

If the cases are new, offer to commit `docs/qa/<feature>.md`.

**Designs.** Only when the feature's screens have designs. Once nothing confirmed is left to fix, list
the designs to update and what each one gains, from the spec's "Differences from the designs" and the
lines of `docs/specs/<feature>.screens.md`. List only what still holds: leave out a line that the spec,
or a later line of that file, decides otherwise. This skill does not change them: whoever keeps the designs
updates them, and the owner approves them. Ask the user whether that is done, or whether the owner
leaves it for later, with the reason recorded where the project tracks its designs.

**Publishing.** When the branch has a spec in `docs/specs/`, nothing confirmed is left to fix, the
designs, if any, are settled, and the user has decided what to do with the rest, offer to push the branch and open the pull request. **Ask,
and wait for a yes.** Follow the rules of the repository for both. The body says what the spec asks,
with its path; the commits; the checks; the QA result and what it did not test; and what was left out.
Then tell the user to run `/rr-dev:audit-pr` on it once its CI finishes.

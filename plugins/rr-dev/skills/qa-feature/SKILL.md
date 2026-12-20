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
- **You report, you do not fix.** No change to the code; the only commit is the approved cases. Nothing is
  published without a yes, and only at the end.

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

After the yes, commit the file alone if it is new or changed, with the commit style of the repository:
a `build-spec --qa` that follows needs a clean checkout. On the default branch do not commit; say so.

## 3. Compare with the designs

Only when the feature's screens have designs. A difference found after the run costs the whole run
again, so look for them first.

Start the app as the driver skill says, with its data in a folder of your scratchpad. Open each screen in
each layout and state that has a design, and put its screenshot next to the design. Compare where each
thing is and how it looks, not only the texts. Leave out what the spec decides, its "Differences from the
designs" and the lines of `docs/specs/<feature>.screens.md`. Then stop the app.

Show the user what is left in one table: the screen, what the design draws, what the app does, and
whether you would change the app or the design. **Wait for the answer.** If the app changes, stop here:
`/rr-dev:write-spec <feature>` records the decisions, those about a design too, `/rr-dev:build-spec`
builds them, and this skill runs after it. Without a spec, it is its own change. If only designs change,
go on, and list them in "Designs", at the end. If you cannot open a design, say which one was not
compared, and go on.

Skip this step only if it was done before and no screen changed since.

## 4. Start the run

With the Bash tool, from inside the repository:

```bash
bash "${CLAUDE_SKILL_DIR}/scripts/qa-run.sh" start [--approved] docs/qa/<feature>.md "<scratchpad directory>"
```

Pass `--approved` only after the user's yes in this conversation. It prints `dir=`, with a copy of
the cases and the commit under test.

Start the app again as the driver skill says, in the background, with new data inside `<dir>/app`. Wait
until it answers. Do what the driver skill calls the start, such as signing in, only if the cases
ask for it.

## 5. Run the cases

Start the agent `rr-dev:qa-runner` with the Agent tool and wait for it. Give it only `dir`, the path
of the driver skill and where the app is listening. Do not tell it what you expect to fail, what
changed, or how the code works.

If it stops halfway, report the rest as not run. Do not complete its results yourself.

## 6. Check the results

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

## 7. Report

Show the summary of `<dir>/report.md` in the user's language. For each failure: what was done, what
happened, what the rule says, and the evidence. Look for its cause in the code now, and give it as
`path:line`. Say what was not tested.

List apart what the runner noticed and no case asks about. Those are observations, not failures: check
them against the rules, and let the user decide.

For each failure say two things more, or that you do not know them:

- **Whom it affects.** A driver may turn on something a person does not have, such as the accessibility
  tree of a screen reader. Repeat a failure of the focus or the keyboard without it, if the project lets
  you. If it goes away, it affects only who uses that.
- **Since when.** Say that it was there before only after repeating it on the earlier commit, and seeing
  there that each step took effect: a save that was never sent proves nothing.

Do not fix anything. Sort each confirmed failure and each observation, and say who takes it:

| What it is | Who takes it |
|---|---|
| The app does not do what the spec or a rule says | With a spec: `/rr-dev:build-spec docs/specs/<feature>.md --qa <dir>`. Without one: its own change, with a test |
| The spec or the rules do not say, or say it two ways | The user decides; then `/rr-dev:write-spec <feature>` amends the spec |
| It was there before this feature, proven as above, or is outside its scope | A record in the project's list of debt, if the user agrees |

After a fix, the cases are run again.

**Designs.** Only when the feature's screens have designs. Once nothing confirmed is left to fix, list
the designs to update and what each one gains, from what the user chose in step 3, the spec's
"Differences from the designs" and the lines of `docs/specs/<feature>.screens.md`. List only what still
holds: leave out a line that the spec, or a later line of that file, decides otherwise. This skill does not change them: whoever keeps the designs
updates them, and the owner approves them. Ask the user whether that is done, or whether the owner
leaves it for later, with the reason recorded where the project tracks its designs.

**Publishing.** When the branch has a spec in `docs/specs/`, nothing confirmed is left to fix, the
designs, if any, are settled, and the user has decided what to do with the rest, offer to push the branch and open the pull request. **Ask,
and wait for a yes.** Follow the rules of the repository for both. The body says what the spec asks,
with its path; the commits; the checks; the QA result and what it did not test; and what was left out.
Then tell the user to run `/rr-dev:audit-pr` on it once its CI finishes.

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

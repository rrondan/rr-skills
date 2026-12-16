# Spec: <feature, in a few words>

- **Status:** draft
- **Rules:** <the identifiers of the project's rules this feature follows or changes>
- **Read first:** <the files every builder reads before anything else, such as `REVIEW.md`>

## Problem

<What is missing today and what it costs, as the user would say it. What exists in the code that this
builds on, with `path`.>

## Requirements

Each one names the project rule it comes from. Numbers stay in this file: tests and commits name the
project's rules, never `R1`.

| # | Requirement | Rule | Checked by |
|---|---|---|---|
| R1 | <one behaviour, with exact data and limits> | <rule id> | <unit test, test against a real database, widget test, QA in the app> |
| R2 | <the next one> | <rule id> | <how> |

### Text on screen

<Only if the feature shows text. Every label, message and error, exactly as it will read.>

| Where | Text |
|---|---|
| <place> | <text> |

## Decisions

The owner's answers to what the rules did not decide. Write their content in the code and the documents,
never their numbers.

| # | Question | Decided | Why |
|---|---|---|---|
| P1 | What about a screen detail this spec does not decide (focus, a loading or error state, a heading, a label, a refresh, going back)? | It follows what a design draws; with no design, the closest screen of the app that has it. With none, the builder chooses. Every screen choice this spec does not decide is listed as an assumption, which the owner checks in the build report. Unless it changes what a user can do, the data or a business rule: that is a question for the owner. | The owner answers what changes what a user can do, the data or a business rule, not every detail |
| P2 | <question> | <the chosen option> | <one line> |

## Differences from the designs

<Only if the feature's screens have designs. Each place where this spec decides something other than a
design, or adds what no design draws. After QA passes, the designs are updated from this table and from
the builds' screen choices in `docs/specs/<feature>.screens.md`. The owner approves them before the push,
or records why they wait.>

| Design | What the spec decides | Decision or requirement |
|---|---|---|
| <design> | <what changes or is added> | <P2, R3> |

## Out of scope

- <what someone could expect here and is not built, and where it goes>

## Done when

1. Every requirement is met, and each one has a test that fails without it, or a QA case.
2. The project's checks pass: <the commands, or "those of `REVIEW.md`">.
3. These documents say what changed: <each file and what it gains>.

## Notes for whoever builds it

- <traps found while writing this: a file that looks right and is not, a helper to reuse, a limit>

## Changes

<Empty until the spec is amended after its approval. One entry per change, newest first.>

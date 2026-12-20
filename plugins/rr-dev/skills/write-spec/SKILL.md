---
name: write-spec
description: Writes the spec of a feature from the project's rules and code, asks you what the rules leave open, has it reviewed cold, and commits it on a new branch once you approve it. Also amends an approved spec when testing finds a gap.
argument-hint: <feature>
disable-model-invocation: true
allowed-tools: Read, Grep, Glob
---

# Write the spec of a feature

Arguments: `$ARGUMENTS`, the name of the feature in `kebab-case`. The spec lives in
`docs/specs/<feature>.md`, and the QA cases of the same feature in `docs/qa/<feature>.md`.

Three rules hold from start to end:

- **The repository is right.** When the request and the code or the rules disagree, say it and
  propose the change. Never write a requirement the code shows to be impossible.
- **The owner decides.** What the rules leave open is a question with options and a recommendation,
  never a silent choice.
- **Nothing is built and nothing leaves this machine.** This skill writes one file and commits it.

If `docs/specs/<feature>.md` already exists on the current branch, skip to "Amend".

## 1. Understand

Read `CLAUDE.md`, `REVIEW.md` if there is one, the rules and the plan of the project that concern the
feature, and the code it would change. Find where the project numbers its rules: requirements cite
those identifiers. If the feature has screens and the repository has designs of them (mockups, boards),
read every one of them.

If the name of the feature and the plan are not enough to know what is wanted, ask once, briefly.

If what is wanted meets the five conditions of step 2 of
`${CLAUDE_PLUGIN_ROOT}/skills/quick-change/SKILL.md`, say that it needs no spec, recommend
`/rr-dev:quick-change`, and let the user choose.

## 2. Draft

Write the draft in your scratchpad, following [templates/spec.md](templates/spec.md), in the language
of the project's documents:

- One behaviour per requirement, with exact data, limits and the rule it comes from.
- Each requirement says how it is checked. Anything a test cannot see goes to QA in the app.
- Every text on screen, word for word.
- Each screen in every state: loading, empty, an error, no connection, one item and many, a field half
  typed, focus and keyboard, tabs and filters, a search, a value missing, and coming back from another
  screen. What a design draws is copied into the spec, and the design is named in "Read first". Where a
  design and the spec differ, the spec wins. What no design draws is decided by a rule, or follows the
  closest screen of the app, as the template's first decision says. It is an open question only when it
  changes what a user can do, the data, or a business rule.
- Each place where the spec decides something other than a design, or adds what no design draws, goes
  in "Differences from the designs". If the repository records the state of its designs, "Done when"
  marks those designs as out of date, with the reason.
- What already exists and must not break, and what happens to existing data.
- "Done when" lists the documents that would become false, and what each one gains.
- "Notes for whoever builds it": the traps you found while reading.

Show the user a short summary and the open questions, each with its options and your recommendation.
**Stop and wait for the answers.** Write them in "Decisions".

## 3. Review it cold

Start the agent `rr-dev:spec-reviewer` with the Agent tool. Give it only the path of the draft and the
root of the repository: not your reasons, not the conversation.

Check each finding against the files yourself. Apply what holds. Tell the user, in a table, what changed
and what you rejected and why. A finding that needs a decision is a question for the user.

## 4. Approve and commit

Show the final draft and the branch it will go on: follow the names of the repository's recent
branches, or ask. **Stop and wait for an explicit yes to the spec.** A yes to a decision is not a yes
to the spec.

After the yes:

1. If there are uncommitted changes to tracked files, stop and show them. Never stash or discard them.
2. Update the default branch from its remote, and create the branch from it.
3. Write the spec in `docs/specs/<feature>.md` with "Status: approved by <the owner> on <date>", and
   commit only that file, with the commit style of the repository.

Do not push. Tell the user the next step: `/rr-dev:build-spec docs/specs/<feature>.md`.

## Amend

An approved spec changes when testing shows that it is silent or ambiguous. A failure against what it
says is not a change: it goes to `/rr-dev:build-spec <spec> --qa <run>`.

1. Read the spec, and the QA report or the question the user brings.
2. If the questions come from a stopped build, check them against the designs and go through the
   states of each screen the change touches, as in "2. Draft": bring the owner every open question at once, so
   the build does not stop again for the next one.
3. Propose the change: the requirements it adds or rewrites, the decision it records, the rows it adds
   to "Differences from the designs", and, as in "2. Draft", the line of "Done when" that marks those
   designs as out of date. Keep the
   numbers: a new requirement takes the next one, a dropped one is struck through with the reason,
   never deleted.
4. Add an entry to "Changes": the date, what changed and why.
5. Offer a cold review (step 3) when the change adds a behaviour; the user decides.
6. **Stop and wait for a yes.** Then commit only the spec on the current branch.

Tell the user the next step: `/rr-dev:build-spec docs/specs/<feature>.md`, which builds only what the
code does not meet yet.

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

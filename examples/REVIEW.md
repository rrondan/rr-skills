# Review instructions

<!-- Template. Copy it to the root of a repository, merge it to the default branch, and replace
     every example rule. Reviews read this file from the base branch, never from the pull request. -->

## What blocks a merge

- Wrong results, lost data or a crash on a path a user can reach.
- A secret, a token or personal data in the code, the logs or the tests.
- A change that breaks one of the rules in the files below.

## Rules to check

Read each of these files. A violation is blocking.

@docs/invariants.md

The decision records are in `docs/adr/`. Read the ones the change touches.

## Do not report

- Formatting, import order, and anything the linter already fails on.
- Generated files.

## Verification

Run only when the pull request has no CI result.

```bash
npm ci
npm test
```

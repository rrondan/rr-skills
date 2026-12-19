<!-- Body of the verdict. The publishing script writes the header above it: the rules used, the
     verdict, the audited commit and the CI result. Do not repeat them, and delete this comment. -->

<Two or three sentences: what the pull request does, and why it does or does not block.>

## Blocking

### B1. <The defect in one sentence>

`path/to/file.ext:123`

<What happens, with concrete inputs and the wrong result.>

**Verified by:** <what the tech lead read or traced to confirm it>

**Fix:** <the smallest change that closes it>

<If there are none: "None found.">

## Suggestions

1. **<Title>** (`path/to/file.ext:45`): <what goes wrong, and why>

<Five at most.>

## Limits

- Not read: <each file by its path, tests included, or "every changed file was read">
- Not run: <commands and why, with the exact error if one failed to start>
- Left out: <suggestions already answered in an earlier audit, and how many for the limit of five>
- Not verified: <claims a reviewer made that could not be confirmed or ruled out>

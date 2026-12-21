## Answer to the audit of `<audited commit>`

<!-- The answer to a verdict of audit-pr, published with `gh pr comment`. The heading above is the first line
     of the body, with nothing before it, not even a blank line: the next audit and the watcher find the
     answers by it. The commit may be the full one or its first 7 characters or more. One row for each
     finding of the verdict, the suggestions numbered in its order, and none left out. In English, in your
     own words: copy nothing from the pull request except names and paths. Write no secret and no real
     data. A weakness that somebody could use is never explained in a public pull request: say only that
     the owner was told, and tell them. Leave out a line below the table that has nothing. Delete this
     comment. -->

| Finding | Answer | Commit |
|---|---|---|
| B1 | Fixed: <what changed>. Test: <name>, fails without the fix | `<commit>` |
| S1 | Holds. Left for after the merge: #<issue> | |
| S2 | Does not hold: <evidence, with `path:line`> | |
| S3 | Not taken: <reason> | |

Found by a review of these fixes before publishing: <each blocking problem fixed then, with its commit>

Verification on `<last commit>`: <the commands and their exit codes>

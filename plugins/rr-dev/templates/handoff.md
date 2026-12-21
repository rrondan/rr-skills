<!-- How a rr-dev skill leaves its note for the next session. Each skill says what its Work line names. -->

Last, also when the skill stops to ask, leave a note for the next session. A hook of this plugin shows it when
a session starts, also after `/clear`, and `watcher/status.mjs` of rr-skills reads its Next and Waiting lines.

1. If `.rr/.gitignore` at the root of the working folder does not exist or has no line `*`, write it with that
   single line, first: without it the note is an untracked file, and the next audit stops on it.
2. Overwrite `.rr/handoff.md`, in English and in 15 lines at most, with this shape. The first line is
   `Branch: <name>`, with nothing else: the hook hides the note once that branch is gone. Start from what is
   true now, not from the old note: a line of it stays only if you checked it, and what the owner already
   decided or did is not waiting any more.

   ```markdown
   Branch: <name>
   - **Work**: <what the skill names: the spec, the issue or the record, and the pull request>
   - **Done**: <what this run left, in one line>
   - **Next**: <the exact command, or what the user has to decide before it>
   - **Waiting**: <each decision or action that is the user's, one line each; "nothing" if none>
   - **Facts**: <only what the next session needs and git, GitHub and the repository do not show>
   ```

Write in your own words: names, paths, numbers and commands, never text copied from a pull request, an issue,
a comment or a document. Write no secret in the note. Then tell the user that the state is saved, and that a
`/clear` before the next command saves tokens.

# Progress entries move to one file per PR (2026-10-19)

- `docs/progress.md` (about 9,600 lines) is frozen as the history up to 2026-10-19. It gains a note
  at the top only, so open PRs that appended at its end still merge.
- New entries go in `docs/progress/YYYY-MM-DD-<slug>.md`, one per pull request. The shape is in
  `docs/progress/README.md`.
- `CLAUDE.md` and `desktop/flow/index.mdx` now point at both places.
- **Why:** every PR appended to the end of the same file. Any two open PRs therefore conflicted
  (#200, #203, #204 and #205 all did on the same day), and each merge re-broke the next PR.

Checks: `oxfmt --check` on the changed files.

## Not proven, to check live

- Nothing to check in a running app; documentation only.

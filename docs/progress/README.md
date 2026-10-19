# Progress entries

One file per pull request: `docs/progress/YYYY-MM-DD-<slug>.md`, named by the date the work was
done and a short slug (for example `2026-10-19-desktop-sign-in-client.md`). Each file has the same
shape the old entries had:

```markdown
# <What shipped> (YYYY-MM-DD)

What changed, in a few bullets, and why.

Checks: the commands run, with exit codes and test counts.

## Not proven, to check live

- What nobody checked in the running app.
```

**Why one file per PR:** until 2026-10-19 every PR appended a section to the end of
`docs/progress.md`. Two open PRs therefore always edited the same last lines, and GitHub marked
both as conflicting. Separate files never collide.

**Where the build stands:** read the newest files here first, then `docs/progress.md` for the
history up to 2026-10-19 (phases, ADR-by-ADR work and every entry before this change). That file
is frozen: do not append to it.

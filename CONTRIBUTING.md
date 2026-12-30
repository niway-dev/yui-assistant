# Contributing

Yui is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE) (not an open
source license). It is maintained by one person.

## Pull requests are not accepted at this time

Outside pull requests will be closed without review. This is a capacity and licensing decision,
not a judgement of your work, and it may change (see the license invariant in `docs/architecture.md`).

**Issues are welcome.** Use the issue templates for bugs and feature requests. For security
problems, do not open an issue: follow [SECURITY.md](SECURITY.md).

## Running it locally

You need macOS on Apple Silicon, [Bun](https://bun.sh), and Homebrew. See
[`apps/desktop/README.md`](apps/desktop/README.md) for the full local setup. In short:

```bash
bun install --frozen-lockfile
bun run --cwd apps/desktop setup:electron
bun run setup:local          # builds the local engines, downloads verified models (large)
bun run dev:desktop
bun run verify               # the repository's full check
```

## Conventions (for reference and for forks)

- Commits follow [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat(desktop): ...`, `fix(web): ...`, `docs: ...`).
- Code, comments, commit messages and documentation are written in English.
- Docs track the code: a change a person can observe updates its docs in the same change
  (see "Docs track the code" in [`CLAUDE.md`](CLAUDE.md)).

## Clean-room rule

Anyone touching code must respect the [clean-room invariant](docs/architecture.md): the desktop
app is an independent implementation. Do not copy, translate or port code from
`cheating-daddy-cris` or `sohzm/cheating-daddy` (GPL-3.0), and do not read their source while
working on this repository. The provenance record is in
[`docs/provenance-ledger.md`](docs/provenance-ledger.md).

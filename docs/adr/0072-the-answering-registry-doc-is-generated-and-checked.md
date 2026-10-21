# ADR 0072 — The answering registry's reference page is generated from the code and checked in `verify`

- **Status:** accepted; implemented on `feat/answering-registry` (2026-10-21); not verified in the running app. Proposed the same day (owner decision; recorded by
  `docs/specs/2026-10-21-answering-tiers-vendors-models-design.md`, backlog
  csdev19/invisible-assistant#235). Trial: revisit after the third registry
  change or on 2026-12-01, whichever comes first (see Reopen when).
- **Date:** 2026-10-21
- **Relates to:** [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) (the
  registry this documents), the "Docs track the code" rules in `CLAUDE.md`, the feature-docs trial
  (`features/index.mdx`, 2026-10-19).

## Context

The owner wants the answering decisions — which tiers, vendors and models exist, which are
available, coming soon or disabled, and why — kept in Markdown so they can be reviewed, and wants it
to be visible when someone changes the code and not the Markdown. A hand-kept page drifts the day
after it is written; the repo already removed its hand-kept ADR index for that reason
(`bun run adr:list` reads the ADRs instead).

Two mechanisms exist in the ecosystem. **Generate the page from the code and fail CI when the
committed page differs** (jsdoc-md's `--check`, webpack-doc-kit's validation step). **Bind a page to
the files it covers and fail when those files change without the page** (codocia). The first makes
the facts exact but says nothing about the reasons; the second guarantees only that the page was
touched.

## Decision

1. **`docs/reference/answering-registry.md` is generated.** `scripts/answering-registry-doc.ts`
   reads the registry from `@invisible-assistant/domain/answering` and renders tiers, vendors, models,
   statuses, `decidedBy`, option choices and credit weights as Markdown tables between
   `<!-- generated:answering-registry -->` … `<!-- /generated -->` markers. Prose outside the markers
   is hand-written and kept.
2. **`bun run docs:answering` writes it; `verify` runs `bun run docs:answering --check`**, which exits
   non-zero when the committed file differs from what the code produces. CI and the pre-push hook
   already run `verify`.
3. **Reasons live in the ADRs, not in the generated page.** Every registry change adds a dated
   `## Amendment` to ADR-0069 with the date, the expectation and the options discarded, so a later
   reader can return to them. The generated page links ADR-0069.
4. **This is a trial.** The mechanism is judged on whether it caught a drift or got in the way, after
   the third registry change or on 2026-12-01.

## Alternatives rejected

- **A hand-kept page with a "last verified" date.** The feature-docs trial already tests that
  approach for prose; for a table of facts the code is the better source.
- **A "touched together" rule only** (fail when `answering/*.ts` changes and the page does not). A
  cosmetic edit satisfies it; it proves the page was opened, not that it is right. Kept as a possible
  addition if the trial shows the prose goes stale.
- **Both mechanisms from the start.** Two checks for one page before the first has proven itself.
- **Generate the ADR amendments too.** A generator cannot write why a decision was taken.

## Consequences

- One script, one `package.json` entry, one line in `verify`, one generated file under
  `docs/reference/`.
- A registry change without regenerating the page fails `verify` locally and in CI, with the diff.
- The script imports `packages/domain`, which is pure, so it runs under `bun` with no build step.

## Non-goals

- Documenting anything but the answering registry this way; other reference pages are not changed.
- Replacing the flow pages or the feature docs, which describe behaviour, not the registry.

## Reopen when

- After the third registry change, or on 2026-12-01: did the check catch a drift, did it block a PR
  for a cosmetic reason, did anyone bypass it? Then keep, add the "touched together" rule, or drop it.

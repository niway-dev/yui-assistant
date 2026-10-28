# ADR 0002 — Clean-room policy for the desktop overlay product

- **Status:** accepted. The "proprietary" licence paragraph is superseded by
  [ADR 0086](0086-publish-the-repository-as-source-available-under-polyform-noncommercial.md)
  (2026-10-27); the clean-room rules are unchanged.
- **Date:** 2026-09-03
- **Applies to:** the desktop overlay product being built inside this repository (a
  memory assistant for live conversations, distinct from the `apps/desktop` Todo
  example the template shipped).

## Context

A previous implementation of this product exists at
[`cheating-daddy-cris`](https://github.com/csdev19/cheating-daddy-cris), itself a
fork of [`sohzm/cheating-daddy`](https://github.com/sohzm/cheating-daddy)
(GPL-3.0). It was run in real sessions, measured and audited; it is closed for
further feature work. Its `documentation/` directory — specifically
`09-reimplementation-reference.md` (the behaviour specification) and
`03-decisions.md` (31 decisions with their reasoning) — is the hand-over to this
project. Its `src/`, `test/` and `tools/` directories are the old implementation.

Authorship there splits cleanly: `src/core/`, its tests, `tools/transcribe-bench.js`
and `documentation/` are the prior author's own 2026 work and could in principle be
relicensed; the rest (`src/utils/window.js`, `renderer.js`, `gemini.js`, `cloud.js`,
`localai.js`, `native-ai-runtime.js`, `storage.js`, `index.js`, `preload.js`,
`audioUtils.js`, the Lit views) is `sohzm` and upstream's, and copying or
translating it would make this project derivative and GPL-3.0. One exception
inside `core`: `vad.js`'s `VAD_MODES` threshold constants are lifted verbatim from
upstream's `localai.js`.

Copyright ownership of `src/core/*` would legally permit re-publishing those exact
files under a new licence. This project chooses not to rely on that distinction.

## Decision

**Independent rewrite, stricter than what copyright ownership would permit.**

1. **No copying or mechanical translation.** No file from `cheating-daddy-cris` or
   its upstream — code, test, asset, binary, prompt or comment — is copied, moved,
   adapted line-by-line, or used as a coding template. Tests are not ported
   verbatim either.
2. **Implement from behaviour-level specifications.** Permitted inputs: the
   `cheating-daddy-cris/documentation/` hand-over, this repository's own ADRs, and
   official vendor documentation (Electron, TanStack, React, the model providers).
   New code, tests, fixtures and comments are authored fresh, in TypeScript.
3. **Do not read the old implementation while coding the replacement.**
   `cheating-daddy-cris/src/`, `test/` and `tools/` are out of bounds for the
   duration of this build — not opened, listed, grepped or searched — including its
   git history. Use Electron's own documentation and this repository's acceptance
   tests instead; a pasted or mechanically translated file is rejected on review.
4. **Retune rather than reproduce VAD.** New thresholds, chosen by benchmarking on
   this repository's own fixtures (Phase 5) — never the upstream `VAD_MODES`
   values or their expression.
5. **Review all third-party material independently.** `kaipu-record-monorepo` is
   MIT and reusable only under its own terms with its notices, after explicit
   per-package approval — see ADR-0005. `SystemAudioDump` and every native binary
   from `cheating-daddy-cris` are excluded until their provenance and licence are
   separately established (relevant to Phase 9's local-model work, not before).
6. **Keep a provenance ledger** (`docs/provenance-ledger.md`, opened by this ADR's
   commit). Every initial package records its source, licence, whether it is
   independently implemented or copied under licence, and a reviewer. Before the
   first external binary release, record an attestation that no code from
   `cheating-daddy-cris` or `sohzm/cheating-daddy` is included.

A private repository does not relax this policy. GPL permits private modification
and use, but an obligation can arise when covered or derivative software is
conveyed to another recipient — the project is clean from its first commit rather
than cleaned only when it becomes public.

**Licence:** proprietary, "All rights reserved", from the first commit. No
MIT/Apache placeholder — see the root `LICENSE` and `package.json#license`. This
is deliberately stricter than the repository's other apps (`apps/web-hono`,
`apps/server-hono`, `apps/desktop`'s Todo example), which stay under whatever
licence the monorepo template already carries; only the overlay product's own
workspace package(s) and app fall under this ADR.

**README attribution.** The overlay app's own README credits the research:

```markdown
## Provenance

This application was independently implemented after research into
[`cheating-daddy-cris`](https://github.com/csdev19/cheating-daddy-cris), itself a fork of
[`sohzm/cheating-daddy`](https://github.com/sohzm/cheating-daddy) (GPL-3.0).

That research informed behaviour-level requirements including a protected Electron
overlay, dual-channel audio labelling, an append-only session thread and explicit
capture controls. No source code from those repositories is included in this
application.
```

This credit is voluntary and factual; it is not a licence obligation and does not
substitute for rules 1–6 above.

## Alternatives rejected

- **Rely on copyright ownership alone** (the author-owned files in `src/core/`
  could be re-published as-is). Rejected: harder to review, harder to explain
  before a commercial release, and it would leave the boundary between
  "author-owned" and "upstream-derived" as a line every future contributor has to
  redraw correctly by hand.
- **Open-source from day one** (MIT/Apache placeholder). Rejected by N2: a
  permissive licence is a grant that cannot be recalled for copies already
  released, and the provenance question is not yet closed enough to make that
  grant.

## Consequences

- Every phase's "Read" section in the plan names a specification section, never a
  file under `cheating-daddy-cris/src`. Any prompt, plan, or agent instruction that
  asks to "check the old code" for this product is a policy violation, not a
  shortcut.
- `kaipu-record-monorepo` is a _separate_ permitted input, gated per-package by
  ADR-0005 — this ADR's rule 5 does not forbid reading it, it requires an explicit
  decision before reusing from it.
- An IP/software-licensing review is required before the first external binary
  release (Phase 10), independent of this ADR — this policy reduces provenance
  risk, it is not a legal guarantee.

## Non-goals

- Relicensing `cheating-daddy-cris` itself, or changing its status as closed for
  feature work.
- A legal opinion. This ADR records engineering policy and its factual basis;
  "Obtain an IP/software-licensing review before the first external binary
  release" (Phase 10) stands regardless of how confident this document is.

## What would reopen this

- A provenance review before Phase 10 finds the rewrite is not in fact clean —
  blocks release, does not change this ADR's rules.
- A deliberate decision to open-source the product after that review passes: the
  default recommendation is Apache-2.0 (permissive, commercial-friendly, explicit
  patent grant); MIT if simplicity outweighs the patent language. Either permits a
  separately operated paid cloud-model service, with auth/quotas/billing enforced
  server-side.
- A future feature that deliberately includes GPL-covered code: that
  component/application ships under GPL-3.0 with corresponding source and
  notices instead — attribution alone does not change that outcome.

## Amendment (2026-10-27)

The **Licence** paragraph above ("proprietary, \"All rights reserved\", from the first commit")
is superseded by [ADR 0086](0086-publish-the-repository-as-source-available-under-polyform-noncommercial.md):
the repository is published as source-available under the PolyForm Noncommercial License 1.0.0.
Rules 1 to 6, including the provenance ledger, still apply. The "open-source" reopen condition
below remains a separate question: PolyForm Noncommercial is not an open-source license.

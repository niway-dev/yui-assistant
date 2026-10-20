# ADR 0067 — Claude review findings block the merge, as review threads the owner resolves

- **Status:** accepted (2026-10-20, owner: "dejar los comentarios como code review en git, como
  accionables y bloqueantes para hacer merge, además que podemos comentarlo", then "ahora
  aplícalo a yui"). Implemented on `feat/claude-review-kit-v1`; the ruleset rule is **not applied
  yet**, so nothing blocks a merge until it is.
- **Date:** 2026-10-20
- **Supersedes:** decision 1 of [ADR 0065](0065-advisory-pr-review-by-claude-code-in-ci.md)
  ("advisory only", one comment per run).
- **Numbering:** 0066 is left for #220, which also added an ADR 0065 and has to renumber.
- **Kit decision:** niway-dev/pr-review-engine ADR 0002 records the reasoning for any repository
  using the kit; this ADR is yui's adoption of it.

## Context

ADR 0065 shipped a reviewer that posts one comment per run. In practice the owner could not answer
a single finding, and following which findings were fixed across rounds meant comparing long
comments by hand. A large pull request (#220) was reviewed one third deep. The owner wants
findings that are actionable, block the merge, and can be answered in place.

## Decision

1. **The review is a GitHub pull request review** (`event: COMMENT`, on the reviewed head commit),
   posted by `scripts/claude-review.ts`.
2. **Blocking findings (correctness and security) are inline threads**, each on its diff line.
   Notes (CLAUDE.md rules, ADR contradictions, the rest) go in the review body and never block. A
   blocking finding outside the diff goes in the body, marked blocking.
3. **GitHub blocks the merge:** the `main release` ruleset gains "require conversation
   resolution before merging". An unresolved thread blocks the merge.
4. **The owner resolves threads; Claude never does.** On `@claude review`, Claude reads its open
   threads and the owner's replies and answers in each one whether the current code addresses it.

## Alternatives rejected

- **A "request changes" review.** It blocks only when approvals are required, and the owner cannot
  approve their own pull requests: every pull request would stay blocked.
- **A required status check.** No Actions trigger for resolving a thread was found, so the check
  could only refresh on the next run; the ruleset rule needs no code.
- **Keeping ADR 0065's single comment.** It cannot be answered per finding.

## Consequences

- Every unresolved conversation blocks the merge, a person's included. In a one-owner repository
  that is the intent.
- A false positive costs one reply and one click to resolve. The kit's spec counts them; too many
  is the condition for its next option.
- The ruleset change alters how the owner merges, so it is applied only after the owner confirms.
- A pull request opened while Claude is unavailable or out of credit has no threads and is not
  blocked: the gate is the threads, not a check that waits for Claude.

## Non-goals

- Approving pull requests, or blocking on notes.
- A required check that a review ran.

## Reopen if

- A second person merges in this repository (their threads would block too, and approvals become
  possible).
- The owner finds resolving threads a chore: the kit's false-positive criterion fails.

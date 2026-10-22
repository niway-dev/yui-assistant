# Claude implementation handoff

> This is a bounded handoff, not blanket approval to implement all proposals. Start after the owner reviews Claude Design's findings and confirms the applicable open decisions. No agent was dispatched by this document.

## What changed in this packet

Product direction moves from permanently free Local/BYOK to a software license with a five-useful-session trial and optional Local-only promotional access. Measurement separates operational account/access records from optional analytics. Current application behavior and public agreements are unchanged.

The owner's second review (2026-10-21) settled: one shared pool; a session counts at the first AI result of an explicit user action, and the automatic post-session digest never spends a unit; early access as a separate promotion until checkout works; online trial authorization at Start; signed bounded offline authorization for paid access; read/export after expiry. Launch blockers outside the design are in [10-launch-readiness.md](10-launch-readiness.md).

Read in risk order: `02-licensing-and-trial.md` (counting/offline and grants), `01-domain.md` (ownership and import boundary), `04-measurement-and-errors.md` (identity/consent), `05-legal-alignment.md` (truthful publication), then `07-verification-and-delivery.md` (evidence). The remaining copy and prompts are design inputs, not executable contracts.

## Execution prompt

```text
Continue Yui's licensed-access and measurement work in invisible-assistant.
Start with docs/specs/2026-10-21-licensed-access-and-measurement/README.md,
all linked topic documents, ADR-0075 and ADR-0076, and the owner's subsequent
decisions and Claude Design review. Read repository/global instructions.

FIRST, VERIFY STATE
- Inspect branch, status, current main and the touched paths. The packet's source
  baseline was 553d8a8; it is not a claim about your current checkout.
- Inspect #183, #202, #235 and PR #45 with the repository's correct GitHub account.
  Their older descriptions are not newer product decisions. #45 was unmerged
  at the audit; re-check rather than assuming its code is present or mergeable.
- Report which design gates remain open. Resolve only the gates needed for the
  slice the owner authorizes; do not silently choose prices, offline validity or
  recovery rules, retention periods or legal operator facts.

PLAN AND IMPLEMENT ONE COHERENT SLICE
- Use docs/plans/ for a task-level working plan. No docs/superpowers/.
- Keep current stack and boundaries. A new package or desktop domain import
  exception needs explicit approval; desktop never imports application.
- Reuse the existing download CTA mechanism and authentication infrastructure.
- Treat plan selection as preference, never payment. Define grants/ledger and
  migration before enforcement. Optional analytics cannot own access state.
- Authorize every entry point, including alternate windows, history inference,
  recap and tier changes; a disabled React button is not enforcement.
- Keep five useful sessions independent of duration. Only the first AI result
  of an explicit user action counts; the automatic post-session digest never
  spends a unit. Protect active sessions; make concurrency, duplicate
  confirmation and recovery testable.
- Adapt #45's lessons to current main. Do not wholesale merge the old branch,
  bypass consent, fingerprint visitors, or send raw errors/profile content.
- Do not implement prompt sync under a telemetry task.
- Keep Terms, Privacy, copy and implementation consistent in the same shipping
  slice. A future design cannot be described as a live feature.

VERIFY
- Follow 07-verification-and-delivery.md. Run required repository checks and
  relevant integration/E2E checks against isolated fixtures/test accounts.
- Exercise actual failure cases, not tests that merely mirror the implementation.
- Report exact commands, exit codes/counts and what each check covers.
- Mark signed install, OAuth/email, permissions, analytics delivery and billing
  as not verified live until actually observed. No production migrations,
  paid API batches, charges or deploys are implicitly authorized here.

HAND BACK
- Explain user-visible behavior and access consequences first.
- List unresolved decisions, pre-existing failures and live gaps honestly.
- Update ADR statuses/amendments, spec banners, feature/flow pages and remove
  the working plan only when its shipping work is complete.
- Commit, push or open a PR only if the owner asks. Do not dispatch subagents
  unless authorized; if authorized, announce the model before dispatch.
```

## Handoff acceptance

The implementer can distinguish settled direction from proposal, knows the repository paths and existing source-of-truth gaps, and has reproducible failure scenarios. An attractive Claude Design prototype is not proof that authorization, consent, payments or data deletion work.

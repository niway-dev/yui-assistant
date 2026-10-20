# Local setup session handoff

**Snapshot date:** 2026-09-21. **Repository:** `invisible-assistant`.

## Start here

The local artifacts were installed and the working tree contains an implementation
that passed automated checks and a real local Ask. **The user subsequently clarified
that they wanted documents and verdicts, not implementation.** They explicitly asked
to retain everything already done and document it for another session.

**Current instruction: preserve the implementation and installed artifacts; continue
with review, documentation and verdicts. Do not infer permission to implement more,
revert, reinstall, commit or publish from this handoff.**

## Reading order

1. [Session context](context.md) — original request, scope correction, baseline,
   changes made, runtime behavior and decision status.
2. [Artifacts and working-tree inventory](inventory.md) — every changed/new file
   at handoff, installed files, pins, hashes and local side effects.
3. [Evidence and verdicts](verdicts.md) — successful checks, failures and remedies,
   what is still unproven, and the next review's deliverable.
4. [Continuation prompt](continuation-prompt.md) — ready to paste into a new session.
5. [Review](review.md) — follow-up static review: per-area verdicts, confirmed
   findings F1–F8, unverified concerns U1–U8 and owner decisions D1–D6.

These are session records, not a replacement for the project's architecture or
feature documentation. They preserve the circumstances of the current dirty tree.

## Repository state

- Branch: `main`, tracking `origin/main`.
- HEAD: `fdd7217` — merge of PR #48, `docs/runtime-binary-distribution-plan`.
- The session started with a clean working tree.
- Before this documentation pass: **25 tracked modified files and 7 untracked files**.
- No implementation commit, new branch, push or PR was created.
- The earlier test results apply to the source snapshot described here. This
  handoff pass adds documents only; future edits require re-evaluating that scope.

## Operational entrypoints

The following commands exist; this list is a reference, not an instruction to run
installers again in the next session:

| Command from repository root                | Effect                                              |
| ------------------------------------------- | --------------------------------------------------- |
| `bun run setup:local`                       | Build missing engines and install/verify weights    |
| `bun run setup:local --rebuild`             | Rebuild both engines; reuse verified weights        |
| `bun run doctor:local`                      | Check installed model hashes and executable startup |
| `bun run doctor:local --smoke`              | Also run real transcription and local inference     |
| `bun run dev:desktop`                       | Launch the development app                          |
| `bun run --cwd apps/desktop test:e2e:local` | Build and test local Ask in Electron                |

## Existing durable references

- [Desktop README](../../../apps/desktop/README.md) — operational setup and first use.
- [Progress (archived)](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning) — final section, "Usable local setup".
- [ADR-0012](../../adr/0012-local-runtime-binaries.md) — existing artifact policy.
- [ADR-0014](../../adr/0014-request-owned-local-reasoning.md) — decisions introduced
  by this implementation; owner acceptance is not established by preserving the files.
- [Provenance ledger](../../provenance-ledger.md) — measured model and runtime origins.
- [Merged distribution plan](../../superpowers/plans/2026-09-16-runtime-binary-distribution.md)
  and [specification](../../superpowers/specs/2026-09-16-runtime-binary-distribution-design.md)
  — still a separate, unimplemented distribution project.

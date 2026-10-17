# Audits

Code audits of `apps/desktop` run before release. Each audit was drafted by a Sonnet subagent
reading the code (the raw notes are in `raw/`) and then verified line by line by Fable, which
confirmed, downgraded or rejected every high and medium finding and wrote the reviewed document.
Nothing was run in the app; "confirmed" means the code does this. Severities are the reviewer's.

| Audit (2026-10-17)                           | Reviewed document                                                        | Raw notes                     |
| -------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| Meeting threads: logic and local storage     | [2026-10-17-meeting-threads.md](2026-10-17-meeting-threads.md)           | `raw/threads.md`              |
| Profiles: storage, prompts, default profiles | [2026-10-17-profiles.md](2026-10-17-profiles.md)                         | `raw/profiles.md`             |
| Parakeet: performance, runtime, distribution | [2026-10-17-parakeet-performance.md](2026-10-17-parakeet-performance.md) | `raw/parakeet-performance.md` |
| Parakeet: noise, accuracy, clarity           | [2026-10-17-parakeet-accuracy.md](2026-10-17-parakeet-accuracy.md)       | `raw/parakeet-accuracy.md`    |
| Live session: long calls (memory, tokens)    | [2026-10-17-live-long-calls.md](2026-10-17-live-long-calls.md)           | `raw/live-long-calls.md`      |
| Live session: content larger than one screen | [2026-10-17-live-multi-capture.md](2026-10-17-live-multi-capture.md)     | `raw/live-multi-capture.md`   |

## Cross-cutting view for the release

**Prioritization:** [Release priority table and ticket drafts](../backlog/2026-10-17-release-priorities.md) deduplicates these findings, records targeted source rechecks and corrections to proposed fixes, and separates existing decisions from open release-scope choices. Priorities are proposed; no tracker tickets have been created by that document.

Findings that appear in more than one audit are one work item each:

1. **`history.md` and the prompt budget.** Threads F1, profiles F2/F6, long-calls F4/F8. ADR-0048's
   amendment requires Ask to stop reading and the digest to stop appending `history.md` in the
   same release; the spec calls it a release gate. Whatever the decision, the stable prefix needs a
   size budget because the default local model runs at 8192 tokens.
2. **Placeholder instructions sent to the model** (profiles F1) and **seeds re-created after
   deletion** (profiles F8): the cheapest high-value fixes in the set; both are in
   `packages/overlay-core/src`.
3. **Digest cannot fit long calls on local** (long-calls F2/F3, profiles F3): digest from the
   recap plus the tail, chunked.
4. **Hole in the middle after a Recap** (long-calls F1): a few lines in `bounded-transcript.ts`.
5. **Engine spawn hardening** (performance F1b/F2): `--max-utterance-length`, `--log-file`, `cwd`.
6. **Measurement before tuning** (accuracy F11): a capture dump and a recording matrix; without it
   no audio change can be judged.
7. **Default thread not applied to the auto-selected profile** (threads F4): the one clear
   normal-flow bug.
8. **Multi-capture continuity** (multi-capture F2): a designed gap, not a bug; the MVP is one PR
   (`imageRefs` + `priorAskId` replaying the parent's evidence).

Decisions only the owner can make are listed at the end of each document under "Open questions".

## Conventions

- One document per audit, dated, in this folder; raw subagent notes in `raw/`.
- Every finding carries `path:line`, a severity, a verdict (confirmed / hypothesis / rejected) and a
  concrete failure scenario. A finding without a citation is not kept.
- Docs that an audit shows to be wrong are fixed in the PR that changes the behaviour, per
  "Docs track the code" in the root `CLAUDE.md`; an audit does not edit them itself.

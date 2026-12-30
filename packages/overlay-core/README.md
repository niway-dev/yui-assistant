# @invisible-assistant/overlay-core

The desktop overlay's pure domain package (`docs/execution-plan.md` Phase 5). No `electron`
import, no `process.platform` read, filesystem root always caller-injected. Builds and tests
standalone — nothing here depends on Electron, a live window, or any other workspace package.

## What's here

| Module                 | Concern                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `event-log.ts`         | Append-only JSONL writer/reader, tolerant of a torn final line.                                                           |
| `session-context.ts`   | The event union (`speech`/`screen`/`ask`/`checklist`) and a minimal in-memory context.                                    |
| `thread-view.ts`       | Projects raw events into UI rows: merges adjacent same-speaker speech, attaches a recent screenshot to the next question. |
| `audio-math.ts`        | Shared RMS primitive used by both `vad.ts` and `level-meter.ts`.                                                          |
| `vad.ts`               | Per-channel voice-activity segmentation: pre-roll, silence-based end, D22's length-based cut.                             |
| `level-meter.ts`       | Level metering with decay — a stopped channel falls to zero instead of freezing.                                          |
| `echo-filter.ts`       | D23: flags (never deletes) a mic turn that closely matches a recent system-channel turn.                                  |
| `transcript-filter.ts` | D25: drops silence-invented text and bracketed non-speech tags.                                                           |
| `testing/`             | Synthetic WAV audio fixtures and hand-authored text fixtures, exported for reuse by `bench/` and by consumers' own tests. |
| `bench/`               | The Phase 5 benchmark tool (`bun run bench`) — see its own header comments for scope.                                     |

## Provenance

Implemented from `cheating-daddy-cris/documentation/09-reimplementation-reference.md` §3-§4 and
`03-decisions.md` D5/D22/D23/D25 — never from `cheating-daddy-cris/{src,test,tools}`, which stayed
unopened for the entire duration of this package's implementation, per
[`docs/architecture.md`](../../docs/architecture.md#clean-room-policy-and-kaipu-reuse-approval).

**VAD thresholds are freshly benchmarked, not carried over** (clean-room rule 4): the RMS-energy
onset/offset thresholds and the silence-frame count are this project's own first-principles
derivation, validated only against this package's own synthetic fixtures. See
the [archived Phase 5 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-5--the-core-package) for the full reasoning and for what still needs real-speech
validation once one exists (Phase 7+).

D22 (length-based cut), D23 (echo detection) and D25 (hallucination filtering) carry their
documented parameters from `03-decisions.md`'s own prose — a permitted input under
[`docs/architecture.md`](../../docs/architecture.md#clean-room-policy-and-kaipu-reuse-approval)
rule 2 (this project's own decision record, not upstream source expression).

## Standalone usage

```sh
cd packages/overlay-core
bun install   # only needed once, from the repo root
bun run check-types
bun run lint
bun run test
bun run bench
```

None of these need any other workspace package, Electron, or a running desktop app.

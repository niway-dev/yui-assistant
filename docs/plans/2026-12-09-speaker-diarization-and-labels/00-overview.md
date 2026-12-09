# Execution plan — Local speaker diarization and per-call speaker labels

- **Base commit:** `55a1db7b` (`main`)
- **Plan branch:** `plan/speaker-diarization-and-labels`
- **Generated:** 2026-12-09
- **Lifecycle:** Ephemeral execution plan living on Draft PR branch `plan/speaker-diarization-and-labels`. Once all issue PRs merge into `main`, absorb surviving facts into the affected `docs/features/*.md` / `apps/documentation/src/content/docs/desktop/*.mdx` docs (`cs-document-feature`), close the Draft PR, and delete branch `plan/speaker-diarization-and-labels`.

## Problems

Yui currently labels speech strictly by physical capture channel (decision D6 / N5): microphone audio is `me`, system audio is `them`. On a group call with five remote participants, every remote voice collapses into a single `Them` speaker; in an in-person meeting or solo session where multiple people share a microphone, every voice collapses into `Me`.

This breaks three core user workflows: live Ask cannot tell who asked or committed to what during a group call; live panel and Call Replay merge consecutive turns from different people into one block with no way to label, merge, reassign, or filter by speaker; and Call Recaps, Digests, and transcript exports cannot carry human speaker names.

What already works and must not regress: two-channel 16 kHz capture (`me`/`them`), immutable append-only `events.jsonl`, `speechSegmentKey` (`<t>:<speaker>`) linking `review.json` and Recap evidence chips, Parakeet v3 transcription health/supervision, capture-hidden in-DOM UI (ADR-0073, ADR-0080, ADR-0091), and clean `Me`/`Them` rendering on standard 1:1 calls.

### Root causes

- **Channel-only speech schema:** `packages/overlay-core/src/session-context.ts:18,31-57` defines `Speaker = "them" | "me"` with no voice-cluster identifier on `SpeechEvent`, and `packages/overlay-core/src/event-log.ts:71-78` only validates channel/text/echo/duration.
- **Channel-only turn merging and formatting:** `packages/overlay-core/src/thread-view.ts:244`, `packages/overlay-core/src/bounded-transcript.ts:114,131`, `packages/overlay-core/src/transcript-md.ts:92`, `packages/overlay-core/src/call-recap.ts:301-303`, `packages/overlay-core/src/digest.ts:114`, and `apps/desktop/src/renderer/src/features/replay/replay-transcript.ts:199-207` all merge and label turns by `speaker`/`track` alone.
- **No speaker sidecar or diarization pipeline:** `apps/desktop/src/main/transcription/transcription-service.ts:985-1085` runs Parakeet with no parallel speaker embedding/clustering, and `apps/desktop/src/main/session/session-manager.ts:491-569` runs digest + recap with no post-call offline diarization pass over saved `.mka` tracks.

## Objective

Ship end-to-end local speaker diarization on both `me` and `them` (fast live per-segment clustering + post-call offline `sherpa-onnx` refinement on saved `.mka` audio) paired with per-call human speaker labels (`speakers.json`) and Thread/Profile name suggestions across the live panel, Ask, Call Replay, Call Recap, Digest, and exports.

### Plan-level success criteria

- [ ] Both `me` and `them` channels separate voices automatically live (Stage A, CAM++ WASM worker in parallel with Parakeet) and refine offline at close when audio is saved (Stage B, `sherpa-onnx-offline-speaker-diarization` + Pyannote 3.0 int8), while single-speaker unnamed channels stay cleanly `Me` / `Them`.
- [ ] Renaming a speaker (`Speaker 1` → `Ana`), merging over-split clusters (with Undo), or reassigning a segment works via in-DOM UI in the live panel and Call Replay and propagates to Ask, Replay, Subtitles, Recap, Digest, `transcript.md`, and `.txt`/`.srt`/`.vtt` exports.
- [ ] Offline refinement preserves live user renames via maximum-overlap cluster matching and never overwrites manual `overrides` or mutates `events.jsonl`.
- [ ] Missing diarization models or worker/binary failures degrade silently to `Me`/`Them` without blocking transcription, Ask, or Recap.

### Out of scope / deferred

- **Cross-call voice recognition (persistent voiceprints):** Storing biometric voice embeddings on disk across calls is explicitly excluded (requires its own privacy/consent ADR); only text name suggestions from recent Thread/Profile `speakers.json` files are included.
- **Cloud-side audio diarization:** Audio stays strictly local per ADR-0081.
- **Splitting a single `SpeechEvent` row in `events.jsonl`:** Stage B assigns the dominant speaker per event; word-level visual splitting in Replay is deferred.
- **Simultaneous overlapped speech separation:** Parakeet decodes one mono stream per channel.

## Shared invariants

Cross-cutting rules every issue in this plan must preserve:

- **Immutable `events.jsonl` & stable `speechSegmentKey`:** `SpeechEvent.speaker` remains `"me" | "them"` and `events.jsonl` is never rewritten. All post-call refinement (`refined`), renames (`labels`), cluster merges (`merges`), and per-segment fixes (`overrides`) live in atomic `sessions/<id>/speakers.json`.
- **Single source of speaker resolution:** Every projection and UI surface resolves effective `voiceId` and display label through `packages/overlay-core/src/speakers.ts` (`overrides > refined > event.voiceId > "${speaker}:1"`, then transitive `merges`).
- **In-DOM capture-hidden UI (ADR-0073, ADR-0080, ADR-0091):** Zero OS-native popups, zero native `<select>` or `title` attributes, zero `cursor ... !important`, and no app activation on live-panel clicks.
- **Non-blocking diarization:** Diarization models (~29.8 MB combined) are SHA-256 pinned, downloaded on demand, and never block starting a session, transcribing, answering, or generating recaps.
- **Monorepo workspace build order:** Always build `@invisible-assistant/overlay-core` and `@invisible-assistant/i18n` before running `apps/desktop` typecheck/tests, and run `bun --cwd apps/desktop exec bun scripts/generate-notices.ts --check` whenever dependencies or `THIRD_PARTY_NOTICES.md` change.

## Execution waves

```mermaid
flowchart LR
  I01["01: Speaker domain & ADR 0092"] --> I03["03: overlay-core projections"]
  I01 --> I04["04: speakers.json store & IPC"]
  I02["02: i18n keys & model catalog"] --> I04
  I01 --> I05["05: Diarization algorithms"]
  I02 --> I06["06: Live panel & context wiring"]
  I02 --> I07["07: Call Replay speaker UI"]
  I02 --> I08["08: Model download & Settings"]
  I03 --> I06
  I03 --> I07
  I04 --> I06
  I04 --> I07
  I04 --> I08
  I05 --> I09["09: Stage A live clustering"]
  I08 --> I09
  I05 --> I10["10: Stage B offline refinement"]
  I06 --> I10
  I08 --> I10
  I09 --> I10
  I09 --> I11["11: Bench harness & docs"]
  I10 --> I11
```

| Wave   | Issues           | Parallelizable?                                                                                                                                                       | Gate before next wave                                                          |
| ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Wave 1 | `01`, `02`       | Yes (disjoint packages: `overlay-core`+ADR vs `i18n`+catalog; branch from `origin/main`)                                                                              | Both pass builds, tests, and `adr-list.test.ts`                                |
| Wave 2 | `03`, `04`, `05` | Yes (disjoint files across `overlay-core` projections, `desktop` IPC/preload, and `overlay-core` algorithms; `03`/`05` depend on `01`, `04` depends on `01` and `02`) | All three pass builds, `check-types`, lint, and unit tests                     |
| Wave 3 | `06`, `07`, `08` | Yes (disjoint files: live panel+context vs Replay vs Settings+downloader; stack via `gh stack`)                                                                       | All three pass tests, `lint`, notices check, and before/after UI evidence      |
| Wave 4 | `09`             | Sequential (touches `main/index.ts`, `transcription-service.ts`, `desktop/package.json`)                                                                              | `electron-vite build`, worker tests, and `transcription-service.test.ts` pass  |
| Wave 5 | `10`             | Sequential (touches `main/index.ts`, `session-manager.ts`, `desktop/package.json`, staging scripts)                                                                   | `electron-vite build`, diarization/session/recap tests, and notices check pass |
| Wave 6 | `11`             | Sequential (final bench harness + living desktop `.mdx` docs)                                                                                                         | `diar-bench.test.ts`, `verify:shared`, and `verify:desktop` exit `0`           |

## Issue index

| ID  | Issue doc                                                                                                                                          | Priority | Wave   | Risk      | Depends on     | Workers        | Outcome                                                                                                              | Status  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------ | --------- | -------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- | ------- |
| 01  | [01 — Add speaker voice domain types, event-log validation, pure resolution, and ADR 0092](./01-speaker-domain-and-resolution.md)                  | P0       | Wave 1 | 🟡 Medium | None           | Sonnet + Haiku | `VoiceId`, `SessionSpeakers`, pure resolution/merge/numbering helpers, and ADR 0092                                  | Pending |
| 02  | [02 — Add speaker EN/ES i18n keys and pinned diarization model catalog](./02-speaker-i18n-and-model-catalog.md)                                    | P0       | Wave 1 | 🟢 Low    | None           | Sonnet + Haiku | Complete EN/ES `"speakers"` i18n keys and SHA-256 pinned CAM++ + Pyannote catalog                                    | Pending |
| 03  | [03 — Propagate speaker voice IDs and labels across all overlay-core projections](./03-overlay-core-speaker-projections.md)                        | P0       | Wave 2 | 🟡 Medium | 01             | Sonnet + Haiku | Turn splitting and resolved labels in Thread, Ask transcript, Markdown, Recap, and Digest                            | Pending |
| 04  | [04 — Add speakers.json atomic store, IPC handlers, suggestions, and preload contract](./04-session-speakers-store-and-ipc.md)                     | P0       | Wave 2 | 🟡 Medium | 01, 02         | Sonnet + Haiku | Atomic `speakers.json` store, rename/override/merge IPC, Thread/Profile suggestions, preload API                     | Pending |
| 05  | [05 — Implement pure diarization port, Kaldi Fbank, online clusterer, and offline alignment](./05-diarization-algorithms-overlay-core.md)          | P0       | Wave 2 | 🟡 Medium | 01             | Sonnet + Haiku | `SpeakerEmbeddingPort`, 80-bin Kaldi Fbank, channel-aware online clusterer, and Stage B aligner                      | Pending |
| 06  | [06 — Wire speaker labels into live panel, inline rename, Ask, Recap input, and session close](./06-live-panel-and-context-speaker-wiring.md)      | P0       | Wave 3 | 🟡 Medium | 02, 03, 04     | Sonnet + Haiku | Live panel multi-speaker bubbles + inline in-DOM rename, and `speakers.json` wired to Ask/Recap/Digest               | Pending |
| 07  | [07 — Add Call Replay speaker labels, turn grouping, filters, rename/merge/reassign, and exports](./07-call-replay-speaker-labels-and-controls.md) | P0       | Wave 3 | 🟡 Medium | 02, 03, 04     | Sonnet + Haiku | Call Replay turn headers, in-DOM rename/merge/reassign, speaker filters, Subtitles, Recap `OwnerChip`, named exports | Pending |
| 08  | [08 — Add diarization model downloader, Settings row, toggle persistence, and notices](./08-diarization-model-download-and-settings.md)            | P1       | Wave 3 | 🟢 Low    | 02, 04         | Sonnet + Haiku | Atomic ~29.8 MB model download IPC, `speakerDiarizationEnabled` setting, Settings row, updated notices               | Pending |
| 09  | [09 — Implement Stage A live speaker clustering via WASM embedding worker in TranscriptionService](./09-stage-a-live-speaker-clustering.md)        | P0       | Wave 4 | 🔴 High   | 05, 08         | Sonnet + Haiku | Parallel CAM++ WASM worker clustering both `mic` and `system` live with 350 ms non-blocking budget                   | Pending |
| 10  | [10 — Implement Stage B post-call offline diarization refinement and Re-detect IPC](./10-stage-b-offline-diarization-refinement.md)                | P1       | Wave 5 | 🔴 High   | 05, 06, 08, 09 | Sonnet + Haiku | `.mka` Opus decode + supervised `sherpa-onnx-offline-speaker-diarization` before Recap + Re-detect IPC               | Pending |
| 11  | [11 — Add diarization benchmark harness and update living desktop documentation](./11-diarization-bench-and-docs.md)                               | P2       | Wave 6 | 🟢 Low    | 09, 10         | Sonnet + Haiku | Diarization benchmark scorer (`diar-bench.ts`) and updated desktop `.mdx` reference & flow docs                      | Pending |

## Decisions for owner review

Decisions marked `review-in-PR` across the issue docs. Approve or veto in PR comments before starting execution (defaults apply if uncontested):

| Issue | Decision                                                                          | Default choice                                                                | Alternative                                                                      | Owner call                              |
| ----- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| 01    | Numbering of unnamed speakers in hybrid calls (2+ voices on both `me` and `them`) | Unique call-wide sequential numbers (`Speaker 1..N`) with `ME`/`THEM` badge   | Independent per-channel numbering (two different people both called `Speaker 1`) | [ ] Confirm default / comment to change |
| 02    | Pyannote segmentation 3.0 quantization                                            | `model.int8.onnx` (1.54 MB; total pack ~29.8 MB)                              | FP32 `model.onnx` (5.99 MB; total pack ~34.3 MB)                                 | [ ] Confirm default / comment to change |
| 05    | Guard against false splits on `mic` (`me`) channel                                | Two-hit confirmation + `>= 2 s` / `sim < 0.30` strong single-hit escape hatch | Same immediate single-hit threshold as `them`                                    | [ ] Confirm default / comment to change |
| 09    | Live Stage A embedding runtime                                                    | `onnxruntime-web` WASM in Node `worker_threads` behind `SpeakerEmbeddingPort` | Custom native C++ helper linked to `libsherpa-onnx-c-api.dylib`                  | [ ] Confirm default / comment to change |
| 10    | Main-process `.mka` Opus track decoder for Stage B                                | `mediabunny` demux + `opus-decoder` (WASM, zero FFmpeg)                       | Bundled `ffmpeg` binary or hidden renderer WebCodecs window                      | [ ] Confirm default / comment to change |
| 10    | Default Stage B `--clustering.cluster-threshold` per channel                      | `me: 0.65`, `them: 0.55` (higher merges more on `mic`)                        | Equal `0.55` on both channels                                                    | [ ] Confirm default / comment to change |

## Execution prompt

```text
Execute the approved implementation plan in /home/cristian/Documents/Workspace/Personal/invisible-assistant from plan branch `plan/speaker-diarization-and-labels`.

Start here:
1. Ensure the plan branch is checked out in its own worktree (`git worktree add .claude/worktrees/plan-speaker-diarization-and-labels origin/plan/speaker-diarization-and-labels` if not already present) and read `.claude/worktrees/plan-speaker-diarization-and-labels/docs/plans/2026-12-09-speaker-diarization-and-labels/00-overview.md` in full.
2. Locate the Draft PR (`gh pr list --repo github.com/csdev19/invisible-assistant --head plan/speaker-diarization-and-labels --state open`) and read all owner review comments. Apply any vetoes or updated decisions before writing code. If any `review-in-PR` decision is still contested or blocked by an unresolved owner question, stop on that issue and report it instead of guessing.
3. Fetch `origin/main` and check every issue's `Status` in `00-overview.md` so you resume cleanly and never repeat completed work.

Execution rules (do not drop anything):
- Follow the wave order in `00-overview.md`:
  - Wave 1: 01, 02 (parallelizable, disjoint packages)
  - Wave 2: 03, 04, 05 (parallelizable; 03 & 05 depend on 01, 04 depends on 01 & 02)
  - Wave 3: 06, 07, 08 (parallelizable, depend on Wave 1 + Wave 2)
  - Wave 4: 09 (depends on 05, 08)
  - Wave 5: 10 (depends on 05, 06, 08, 09)
  - Wave 6: 11 (depends on 09, 10)
- For each issue `01`..`11`, read `.claude/worktrees/plan-speaker-diarization-and-labels/docs/plans/2026-12-09-speaker-diarization-and-labels/NN-<issue>.md` (matching the exact filename in `## Issue index`) in full before editing code.
- Branch and worktree topology (keep plan docs out of code PRs):
  - Never edit in the main checkout. Ensure local `user.email` is `cristiansotomayor.dev@gmail.com` (`github-csdev` / `csdev19` per `~/GITHUB_ACCOUNTS.md`).
  - Wave 1 issues branch from `origin/main` in isolated worktrees (for example, `git worktree add .claude/worktrees/feat-speaker-domain -b feat/speaker-domain-and-resolution origin/main`, using each issue's `Suggested branch`). Never branch an issue from `plan/speaker-diarization-and-labels`.
  - Dependent Wave 2+ issues stack cleanly using `gh stack` (`cs-cook/references/stack.md`) — never `gh pr create --base <branch>`.
- Model roster split (see `~/.agents/rules/model-roster.md`):
  - Run logic, contract changes, non-trivial tests, and independent diff review on **Sonnet medium/high** (Claude) or **Hydrogen medium/high** (Antigravity).
  - Run mechanical edits, fixtures, boilerplate wiring, doc/instruction updates, and read-only sweeps on **Haiku high** (Claude) or **Flash / Flash Lite / Hydrogen low** (Antigravity).
  - Give each worker a tight brief pointing to `.claude/worktrees/plan-speaker-diarization-and-labels/docs/plans/2026-12-09-speaker-diarization-and-labels/NN-<issue>.md` and exact file ranges — never dump the entire conversation.
- Honor settled decisions in each issue doc. Do not re-litigate or silently replace them.
- Follow TDD strictly for every unit (`U1`, `U2`, ...): write the failing test first, verify it fails for the right reason, implement the smallest change to pass, then run every command in `## Verification` (capturing exit codes directly, never piping away exit status; always build `@invisible-assistant/overlay-core` and `@invisible-assistant/i18n` before testing `apps/desktop`).
- Delivery gates per issue:
  - Issues `06`, `07`, and `08` change visible desktop UI: capture the before state via `cs-capture-evidence` before editing and attach before+after evidence to the PR.
  - Verify every `AC` checkbox in the issue doc with concrete evidence.
  - This repository configures Wachiman (`.github/workflows/wachiman-review.yml`): run `cs-review-loop` locally and fix real findings before pushing.
  - Open one PR per issue (following `cs-write-handoff` and `.github/pull_request_template.md`'s required `## Docs` section; set `Issue: None` or link the tracker issue if one was created, and reference `plan/speaker-diarization-and-labels`). Never merge automatically.
- Persist progress after every issue so nothing is lost across compactions or sessions:
  - Update the `Status` column in `.claude/worktrees/plan-speaker-diarization-and-labels/docs/plans/2026-12-09-speaker-diarization-and-labels/00-overview.md` to `In progress (<branch>)`, `Done (<PR URL>)`, or `Blocked (<reason>)`, commit, and push to `plan/speaker-diarization-and-labels`.
- Code drift & escalation:
  - If current `HEAD` drifted from a `file:line` citation in the issue doc, inspect the live code first. If only line numbers moved, proceed and note the delta; if the underlying contract changed, mark the issue `Blocked`, document the exact discrepancy, and continue independent issues in the wave.
  - Never silently skip an acceptance criterion, swallow a failing test, or bypass a check.

Closeout:
- When every issue in `## Issue index` is complete (or explicitly blocked with owner action needed), report a final 1-to-1 status table covering every ID (`01`..`11`) with PR links, verification results, and any blockers.
- After all issue PRs merge into `main`, run `cs-document-feature` to absorb durable behavior/decisions into the affected `docs/features/*.md` / `apps/documentation/src/content/docs/desktop/*.mdx` docs, then close the `plan/speaker-diarization-and-labels` Draft PR and delete branch `plan/speaker-diarization-and-labels`.
```

## Closeout & cleanup

1. Keep the plan branch checked out in `.claude/worktrees/plan-speaker-diarization-and-labels` while executing. After each issue PR opens or merges, update its `Status` cell in `## Issue index` to `In progress (<branch/PR>)`, `Done (<PR URL>)`, or `Blocked (<reason>)` and push to `plan/speaker-diarization-and-labels`.
2. After the final issue PR (`11`) merges into `main`, run `cs-document-feature` to absorb surviving architecture/behavior decisions into the affected `docs/features/*.md` docs, then close the `plan/speaker-diarization-and-labels` Draft PR and delete branch `plan/speaker-diarization-and-labels`.

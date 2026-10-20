# Local usability roadmap — model downloads, language switching, and follow-ups

> **Partly built (checked 2026-10-16); the "nothing implemented" status below is stale.** Built:
> in-app model downloads with a disk-space check and resume (section 1, for language models
> `apps/desktop/src/main/models/disk-space.ts`, `ipc/llm-models.ipc.ts`; for Parakeet
> `main/transcription/parakeet-download.ts`) and readiness/availability checks, both surfaced in
> the setup wizard and Settings. Whisper no longer exists (ADR-0025), so every Whisper downloader
> and model reference is historical. The Spanish language switch (section 2) and the follow-ups in
> section 3 should be checked against the current code and the `desktop/flow/` pages before relying on them.

> **Status: proposed product backlog, not an approved implementation**
> (2026-09-21). It collects items raised during the first real local sessions.
> Nothing listed here is implemented on `main`. Where a branch exists, its state
> is named explicitly.

Related roadmaps, which this document does not replace:

- [Guided transcription setup](2026-09-04-guided-transcription-setup-roadmap.md):
  meeting-language and priority onboarding, model recommendation. Its
  "Multilingual release" and "Mixed-language support" stages are the long-term
  home for the language work below.
- [Provisional live captions](2026-09-04-provisional-live-captions-roadmap.md)
- [Contextual vision Ask](2026-09-10-contextual-vision-ask-roadmap.md)
- Evidence behind the items below:
  [transcription quality baseline](../learning/2026-09-21-transcription-quality-baseline.md)
  and the local-setup review in `docs/handoffs/2026-09-21-local-setup/review.md`.

## 1. In-app model downloads with a disk-space check — priority: highest (blocker)

This is the first item on purpose. Without it, local mode works only on a
machine that was prepared by hand with `setup:local` and happened to have
enough free space. Development and testing on other machines are blocked.

### Status (2026-09-22): implemented for language models, on branch `feat/llm-in-app-download`

- **Download/cancel/progress for language models** are built —
  `window.api.llmModels.download`/`cancel`/`onProgress`, backed by
  `src/main/ipc/llm-models.ipc.ts` — reusing `model-download.ts`'s
  resumable-`.partial`-then-verify shape (generalized to take a plain
  `{id, file, bytes, sha256}` entry and an explicit URL, so the same function
  now serves both catalogs).
- **The pure disk-space check** (`required = entry.bytes − existingPartialBytes + margin`,
  margin = max(1 GiB, 10% of bytes)) lives in `src/main/models/disk-space.ts`,
  unit-tested independently of any real filesystem, and is exposed through
  `LlmModelState.diskCheck`, recomputed on every `list()` call and rechecked
  again at download start.
- **Both Home and Settings** get the download surface — the roadmap named
  Settings only, but the owner's actual request ("a Download button for every
  not-installed item in the Home model selector") extended it to Home's
  Answers row too. Home's not-installed local models are now selectable
  (previously disabled); selecting one surfaces size, the disk requirement,
  and Download/Cancel/Retry inline. One shared hook (`useLlmDownloads`) and
  one shared component (`LlmDownloadPanel`,
  `src/renderer/src/features/models/`) back both surfaces.
- **Engine-missing stays a distinct, honest state**: `LlmModelState.engineReady`
  reports whether `llama-server` is present, independent of any one model's
  weights. A model whose weights are on disk but whose engine is missing
  shows "The local engine is missing. Run `bun run setup:local`…" — it never
  claims readiness on the strength of the weights alone (ADR-0012 Stage 2, the
  in-app engine install, remains out of scope).
- **Not done here:** `setup:local`'s own disk check (the CLI still downloads
  without checking free space first), the engine-build temporary-space
  estimate, and Whisper-model disk-space UI (the existing Whisper downloader
  in Settings does not yet show a requirement — only the language-model
  surface does, since that is what this task scoped).
- **Update (2026-10-07):** `setup:local` now refuses before any network or
  build work when the language model and Parakeet checkpoint still to fetch
  would not fit (`apps/desktop/scripts/local-setup-disk.ts`, same formula as
  `disk-space.ts`, one margin for the whole run; `--assume-free <bytes>`
  exercises the refusal). The engine-build temporary-space estimate remains
  deferred until measured, as the proposal below says.

The rest of this section is the original proposal, kept for the parts not
yet built.

### Product rule (owner decision, 2026-09-21)

- Any catalog model can be selected.
- **A local model must be downloaded before it can be used.** Settings shows a
  **Download** button for every local model that is not on disk, with its size.
  Selection alone never implies readiness.
- **Cloud providers need no download.** No button, no disk check.
- The disk-space check gates every download button (below).

### Download button — current state and proposal

- **Whisper models:** an in-app downloader already exists
  (`src/main/transcription/model-download.ts`, `downloadModel`).
- **Language models:** there is none. Settings says "In-app language-model
  downloads are not available yet", and the only path is the developer command
  `bun run setup:local`.
- **Proposal:** extend the same download operation to language-model catalog
  entries. Reuse the pinned `source`, exact `bytes` and `sha256`, the
  resumable `.partial` file, and hash verification before rename.
- **Progress, cancel and retry** in Settings. A download never replaces a model
  in use by a running session.
- **The engine binary is separate from model weights.** Until ADR-0012 Stage 2
  ships signed runtimes, a missing `llama-server` or `whisper-server` must be
  reported as its own unmet requirement. Downloading weights alone must not
  claim local mode is ready.
- **IPC:** one typed download/progress/cancel boundary in `src/shared/types`
  (`IPC_CHANNELS` / `DesktopApi`). The renderer never receives file paths or
  touches Node.

### Disk-space check

#### Why

No code checks free space today:

- `apps/desktop/scripts/local-setup.ts` (`downloadLlm`) and
  `setup-local-runtimes.sh` download without checking;
- the in-app Whisper downloader (`src/main/transcription/model-download.ts`,
  `downloadModel`) does not check either.

Tier downloads are large, and a failure midway leaves a multi-gigabyte partial
file:

| Model                           | Download (catalog `bytes`) |
| ------------------------------- | -------------------------- |
| Whisper `small.en`              | ~0.47 GB                   |
| Whisper `large-v3-turbo`        | 1.62 GB                    |
| Qwen3.5 2B Q4_K_M (low tier)    | 1.40 GB                    |
| Phi-3.5 Mini Q4_K_M             | 2.39 GB                    |
| Qwen3.5 4B Q4_K_M (medium tier) | 3.01 GB                    |
| Qwen3.5 9B Q4_K_M (high tier)   | 6.17 GB                    |

The Qwen tiers are on branch `feat/qwen-model-tiers` (PR #55, stacked on
PR #52); see `docs/adr/0015-qwen-tiered-local-reasoning-models.md`.

#### Proposal

- **One shared, pure check:**
  `required = entry.bytes − existingPartialBytes + margin`, where margin is
  max(1 GB, 10 % of `bytes`). Compare it with free space on the volume that holds `userData` (`fs.statfs`: `bavail × bsize`).
  The partial file is renamed on the same volume, so the final file needs no
  second copy. `--llm-file`, which copies a local GGUF, needs the full `bytes`.
- **Settings UI:** next to each model, show "Needs X GB · Y GB free on this
  disk". When space is insufficient, disable Download and explain what to free.
  Models already on disk show no requirement.
- **`setup:local`:** refuse before any network or build work, with a clear
  message that names the model, the required and free amounts, and the path.
  Check all selected artifacts together: engines, Whisper model and language
  model.
- **Recheck at download start.** Free space can change between display and
  click. Handle `ENOSPC` mid-download: stop, report plainly, and keep the
  partial only if resuming is supported (curl `--continue-at` already is).
- **Engine builds:** the source builds in `setup-local-*.sh` need temporary
  space for the clone and build tree. Estimate and check it the same way once
  measured.

### Acceptance criteria

- Every local model not on disk shows a Download button with its size. Cloud
  options show none.
- After a verified download, the model shows as on this machine and becomes
  runnable without restarting the app or running `setup:local`.
- A download that would not fit never starts, in the app or in `setup:local`.
  The message states the required and available space.
- The check is a pure function covered by unit tests: exact fit, margin
  boundary, existing partial, `--llm-file` copy.
- The Settings list shows the requirement per model and updates after freeing
  space or reopening Settings.

## 2. Spanish language switch — priority: high

### Why

- The first real sessions sent `language=auto` per segment. Short or noisy clips
  were detected as Russian or German, and Spanish speech was rendered as English.
- Branch `feat/transcription-language-lock` (PR #54, `fe04f68`) locks
  transcription to English. The owner reported a large improvement in
  English calls.
- **Measured side effect:** with the English lock, Spanish speech is
  **translated** into English, with errors ("the Tuesday" for _jueves_). The
  owner speaks Spanish and English, so an English-only lock is not a final
  state.

### Proposal

- **In-call toggle, EN ⇄ ES,** on the overlay, plus an optional global shortcut.
  The language is a per-request field, so the change applies from the **next**
  segment. The event log, Ask, Recap and the digest are untouched.
- **Default per profile, with a per-session override.** Starting a session uses
  the profile's language, and the toggle changes only the running session
  unless "Save as default" is chosen. This matches the guided-setup rule of
  separating "This meeting only" from "Save as my default".
- **Per-channel language, as an option:** "Me" and "Them" can differ, for example
  owner in Spanish and interviewer in English. The capture pipeline already
  separates the two channels.
- **Home select becomes real.** Today it shows a single fixed option. It becomes
  the session's starting language (English, Spanish).
- **Visible state.** The overlay always shows the active language, so a wrong
  setting is noticed before it corrupts a transcript.
- **Later, only if measured worthwhile — bounded auto:** detection limited to
  EN|ES, re-running segments detected as anything else. Measured cost today is
  +0.42 s per segment for detection. "Muy bien" was misdetected even between
  the two languages, so this cannot replace the manual switch.

### Integration points

- The transcription language setter in
  `apps/desktop/src/main/transcription/whisper-server-transcription.ts`: today a
  constant, it becomes a value read per request.
- One typed setter in `src/shared/types` (`IPC_CHANNELS` / `DesktopApi`) and the
  preload bridge. The renderer never touches Node.
- Profile or session settings: new field, validated and migrated in the
  settings store.
- Overlay control and shortcut registration, following existing shortcut
  conventions.

### Acceptance criteria

- Switching during a session changes the language of the next segment only, and
  the switch is visible in the overlay.
- A Spanish sentence spoken while ES is active is transcribed in Spanish, not
  translated. Verify on the real-human fixture set, not synthetic speech only.
- Per-channel languages hold independently when enabled.
- No model reload on switch: large-v3-turbo is multilingual. An English-only
  model (`small.en`) must disable or hide ES instead of silently translating.

## 3. Other follow-ups raised on 2026-09-21

Tracked in detail in the linked documents; listed here so the backlog is in one
place.

| Item                                                                                             | Source                                             | State                                            |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------ |
| Qwen3.5 tiers: 2B low, 4B medium (default), 9B high                                              | owner decision; baseline §9                        | PR #55 / ADR-0015, stacked on PR #52, not merged |
| Tier recommendation from machine RAM, never silently switching models                            | guided-setup "Recommendation and catalog contract" | proposed                                         |
| Neural VAD (whisper-server `--vad` / Silero) against invented "Thank you."                       | baseline §4                                        | proposed                                         |
| Fix the inert no-speech filter (`no_speech_prob` ≈ 1e-10 always)                                 | baseline §4                                        | removed 2026-10-07 (ADR-0023 amendment)          |
| Per-profile vocabulary prompt (Slack, Scalar, Figma, names), which also helps non-native accents | baseline §6                                        | proposed                                         |
| Real-human EN/ES fixture set of the owner's voice, both channels                                 | baseline §11; Flit analysis                        | proposed                                         |
| Engine bake-off: Whisper turbo vs Parakeet v3 vs SpeechAnalyzer                                  | baseline §8                                        | proposed                                         |
| Audio noise reduction and echo re-validation                                                     | baseline §10                                       | deferred by owner                                |
| Local digest: bounded input and deadline (F1); queue-wait budget (F2)                            | local-setup review                                 | open, owner decision D2/D3                       |
| Distribution: signed runtimes, release catalog, in-app installer                                 | ADR-0012 Stage 2                                   | not implemented                                  |
| Thread the session's local model into Digest and Recap (avoids a second model load)              | PR #54/#55 review, 2026-09-21                      | out of scope for PR #55; proposed                |
| E2E: start a session with a non-default tier on Home                                             | PR #54/#55 review, 2026-09-21                      | out of scope for PR #55; proposed                |
| Replace or remove the inert no-speech filter (baseline §4)                                       | PR #54/#55 review, 2026-09-21                      | removed 2026-10-07 (ADR-0023 amendment)          |

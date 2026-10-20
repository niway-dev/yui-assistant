# Guided transcription setup — product roadmap

> **Mostly moot (checked 2026-10-16).** The Whisper model-choice premise is gone: ADR-0025 removed
> Whisper, so there is one transcription engine (Parakeet v3, ADR-0022) and no model table to
> choose from. What exists instead is the first-run setup wizard
> (`apps/desktop/src/renderer/src/features/onboarding/setup-wizard.tsx`, stages access / ready /
> conversation; [archived "First-run setup wizard" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#first-run-setup-wizard-2026-10-07-niw2-81)), which shows Parakeet readiness and
> the in-app download. The language and accuracy-versus-resource preferences described below were
> **not built**; "Mixed-language support" and the O1 remarks are unchanged history.

> **Status: proposed product direction, not an approved implementation**
> (2026-09-04). This proposal extends Phase 11 local-model planning. It does
> not close binary-hosting decision O1.

## Product premise

People know the expected language of a meeting and whether they value lower
resource use or higher transcription accuracy. They should not have to know
Whisper model identifiers, model formats, or quantization names in order to
start a session.

The app should collect those two meaningful preferences and select an eligible
catalog entry. The selected model remains visible, with its disk size and an
honest explanation of the trade-off. Advanced settings retain direct model
selection and a per-session override.

## MVP: English meetings

The first release scope is English-only. Onboarding asks:

1. “What language will your meetings primarily use?” — English in MVP.
2. “What matters more for transcription?” — `Balanced` or `Highest accuracy`.

The app then recommends a model from its own, versioned catalog and downloads
it only after the person sees the model name, download size, and expected
resource profile. The selected preference belongs to the device and applies to
future sessions until changed.

The setup entry point appears after permissions are granted and remains
available from Home as “Review transcription setup.” It must be possible to
change the preference without redownloading a model already on disk.

The initial UI must lead with the user outcome rather than a model identifier.
The recommendation screen states the primary language, the chosen priority,
the concrete model, its download size, and a one-sentence trade-off. Technical
model names remain visible as supporting detail, not the initial decision.

## Candidate policy, pending measurement

No default is approved only from model names. The following candidates define
the benchmark to run on a representative M4 Pro meeting workload:

| User goal                              | Candidate        | Reason to test it                                                                   | Decision evidence                                                                              |
| -------------------------------------- | ---------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| English, balanced resource use         | `small.en`       | English-specialized model with a 466 MiB download.                                  | Transcript error rate, end-of-segment latency, resident memory.                                |
| English, highest accuracy              | `large-v3-turbo` | Existing multilingual reference default; 1.5 GiB download and strong speed profile. | Same measurements, plus correct recognition of names, numbers, negations, and technical terms. |
| Benchmark control, not initial catalog | `medium.en`      | Tests whether an English-specific model establishes a useful quality/resource step. | Add it only if it earns a distinct user-facing recommendation.                                 |

`large-v3-turbo` has no official `.en` variant. It is not automatically
overkill: it may provide the accuracy needed for an interview despite being a
multilingual model. Conversely, `small.en` may be sufficient and materially
lighter. The product decision follows measured meeting samples, not presumed
model size.

The intended initial catalog is therefore two English choices, provided the
benchmark supports them:

| User-facing profile        | Candidate model  | User-facing explanation                                                                         |
| -------------------------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| English — Balanced         | `small.en`       | Smaller download and lower resource use for ordinary English meetings.                          |
| English — Highest accuracy | `large-v3-turbo` | More resource use in exchange for the strongest candidate transcription for important meetings. |

`medium.en` is deliberately not an initial third choice. Add it only if the
benchmark shows a distinct, useful quality/resource tier between those two
profiles.

## Roadmap beyond MVP

Post-release live-caption work is tracked separately in
[Provisional live captions](2026-09-04-provisional-live-captions-roadmap.md):
replaceable captions for immediate comprehension, committed text for reasoning,
and measured latency/accuracy/resource trade-offs. It depends on the working
live pipeline and does not block the initial release.

| Stage                  | User-visible choice                               | Catalog behavior                                                                      |
| ---------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| MVP                    | English; balanced or highest accuracy.            | Benchmark-backed English recommendation.                                              |
| Multilingual release   | English, Spanish, Portuguese, or automatic.       | Choose a multilingual model when the selected language is not English.                |
| Mixed-language support | “This meeting may switch languages.”              | Keep a multilingual model for the session; do not reload a new model on every switch. |
| Advanced settings      | Direct model, language, and per-session override. | Show disk state, download progress, and resource profile.                             |

When a known language is selected, the transcription request should pass that
language to the runtime. Automatic detection is reserved for unknown-language
meetings. A meeting that starts in Spanish and switches to English uses one
multilingual model; the implementation must be evaluated on language changes
before claiming seamless switching.

## Language-model control

The language-model choice remains independent from transcription. The current
fast Qwen 3.5 0.8B Q4 selection determines answer quality and response speed;
it does not improve or reduce speech recognition quality. A session can use a
small local Qwen for private, quick answers while using a larger Whisper model
for accurate live transcription, or route individual questions to a cloud
provider.

## UX requirements

- Explain the outcome, not the runtime details: “English, balanced” rather than
  leading with `small.en`.
- Display the concrete selected model and download size before download.
- Describe trade-offs plainly: lower memory versus higher transcription
  accuracy.
- Do not claim a model is “best” until the benchmark establishes it.
- Permit changing the preference from Home and Settings.
- Never silently replace a downloaded model during a session.

## Required benchmark before implementation decision

Use matching English interview recordings with ordinary speech, accents,
technical vocabulary, names, numbers, and short pauses. The initial catalog
candidate set is `small.en` and `large-v3-turbo`; compare `medium.en` as a
control only if a third tier would be useful. Measure:

1. Transcript correctness, especially errors that alter meaning.
2. Delay from the end of a spoken segment to displayed text.
3. Resident memory and memory pressure with the app, a meeting app, and a
   browser running.
4. Behaviour after a long session and when a question is asked concurrently.

This is the basis for the initial catalog default and the labels shown in
onboarding.

## Form specification and integration handoff

The user accepted the preference-led setup direction. Implementation remains
future work; model recommendations and performance labels require measurement.
This document is the entry point when construction resumes. See also
`../learning/local-ai-session-primer.md` for the learning context and
`2026-09-04-local-models-research.md` for the runtime investigation.

### Entry points and scope

- First run: follow the existing permissions onboarding with meeting preferences.
- Home: “Set up transcription” before configuration, then “Meeting settings”.
- Settings: reopen the same form with the saved answers prefilled.
- Session preparation: show a compact summary and “Change for this meeting”.
  This override is proposed new behavior, not an existing profile capability.
- Do not rerun the questionnaire for every meeting. Keep device defaults and
  explicitly distinguish “This meeting only” from “Save as my default”.
- English is the only supported meeting language in the minimum viable product
  (MVP). Display it as a fixed value instead of a one-option dropdown. Other
  languages belong to the roadmap. Meeting language is independent of interface
  locale and the language requested for generated answers.

### Form fields and plain-language trade-offs

| Step / field                 | Choices and proposed copy                                                                                                                                                                                 | What it controls                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Meeting language             | English for MVP. Later: Spanish, Portuguese, unknown/automatic.                                                                                                                                           | Eligibility of transcription models and explicit decoding language.                             |
| Language changes, later      | “Will this meeting switch languages?” Example: Spanish introduction, English interview.                                                                                                                   | Requires a multilingual model; language-switch behavior must be tested.                         |
| Transcription priority       | “Lower resource use”: leaves more room for other apps; may miss difficult words. “Prioritize accuracy”: aims to preserve difficult speech; may use more memory.                                           | Candidate selection within compatible models. These are preferences, not accuracy guarantees.   |
| Recommendation               | Show selected model, reason, exact download size, already-downloaded state, and measured resource/latency information when available.                                                                     | A reviewable selection before downloading. Show “Not measured on this device” when appropriate. |
| Answers, independent section | “On this Mac”: offline/private processing, extra memory and model-dependent quality. “Configured cloud provider”: less local model memory, Internet and usage charges, selected context sent to provider. | Existing reasoning preference; never infer this from meeting language.                          |
| Final review                 | “Download and prepare” or “Use downloaded model”; allow saving preferences and preparing later.                                                                                                           | Starts preparation explicitly; does not claim readiness from a saved preference alone.          |

Use one benefit and one limitation next to each choice, with “Compare options”
for the fuller table. Avoid forcing a long technical explanation into every
step. Prefer “Prioritize accuracy” over “Highest accuracy” until benchmarks
justify a comparative claim. Advanced settings may show exact model identifiers.

The suggested starting candidate pair remains `small.en` and `large-v3-turbo`.
An English-only model is not inherently lighter than the same-size multilingual
variant: `small` and `small.en` have essentially equal download sizes. The main
resource difference here comes from comparing different model architectures and
sizes. `medium.en` exists but does not automatically form a useful middle tier;
Turbo can be faster despite its name and multilingual capability. Do not use
download size as a substitute for measured running memory or latency.

### Recommendation and catalog contract

Use a deterministic, testable resolver rather than another AI call to choose a
model. Inputs are meeting language, priority, supported device/runtime, available
disk space, and installed models. Output is an eligible model identifier,
configuration, explanation, and any unmet preparation requirement.

Our catalog is a curated compatibility list; Hugging Face is one artifact host.
Each entry needs a stable identifier, supported languages, runtime compatibility,
pinned source revision and filename, exact byte size, integrity checksum,
license/provenance, and benchmark provenance. Runtime executables have their own
distribution and verification; downloading model weights does not install a
working engine by itself.

Hardware capacity may guide a recommendation, but temporary memory pressure must
not silently rewrite saved preferences. Offer the lighter option when justified.
A catalog update must not silently download or substitute another model. Store
the chosen model and catalog revision separately from the user's intent so a
later recommendation can be reviewed.

### Connections to the existing code

| Existing location                                        | Proposed integration                                                                                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/shared/types/settings.ts`              | Add explicit meeting-language, priority, selected-model and setup-version fields. Preserve independent `transcriptionMode` and `reasoningMode`.                         |
| `apps/desktop/src/main/infrastructure/settings-store.ts` | Validate and migrate new fields. Existing users must not become “ready” merely because permissions onboarding was completed.                                            |
| `apps/desktop/src/main/ipc/settings.ipc.ts`              | Validate persisted preferences through the existing settings boundary. Preparation/download actions need a separately defined operation boundary.                       |
| `apps/desktop/src/renderer/src/features/onboarding/`     | Add preference setup after permissions, tracking model preparation independently.                                                                                       |
| `apps/desktop/src/renderer/src/features/settings/`       | Reuse the same form and recommendation summary.                                                                                                                         |
| `packages/overlay-core/src/reasoning-selection.ts`       | Preserve the two independent engine axes and existing confidential-profile restrictions. Keep proposed transcription-model selection separate from reasoning selection. |
| Phase 11 runtime work                                    | Resolve artifacts, verify downloads, start the selected engine, await readiness, and shut down owned processes.                                                         |

The existing transcription preference is global and has no per-profile override.
Before implementing the proposed per-meeting override, explicitly reconcile that
extension with the existing contract; do not repurpose the reasoning model field.

### Preparation and session behavior

Track these states separately: preferences saved → model missing/downloading →
verified on disk → engine starting → ready, plus actionable error states.
Interrupted downloads resume; corrupt artifacts are rejected; already verified
files are reused. A startup failure offers retry and settings access with the
actual cause. Cloud credentials are required only for the selected cloud path.

Starting local transcription must not download or start Qwen. Only load local
reasoning when that mode requires it. Preserve the existing confidential-profile
hard stop when local reasoning is unavailable; this form does not authorize
cloud fallback for confidential data.

Snapshot effective preferences for the session. Changes made during a session
apply to the next session by default. Live language changes with the same
multilingual model are a later, explicitly tested capability. Swapping model
weights must never happen silently in the middle of a meeting.

### Evaluation and acceptance criteria

- A person can complete setup without understanding model names or formats.
- The review explains both transcription and answer destinations and trade-offs.
- English-only MVP does not promise working Spanish or Portuguese support.
- Language selection does not change the interface locale or reasoning provider.
- Saving preferences is distinct from downloading and from engine readiness.
- No timing, accuracy or memory claim comes from file size or an untested label.
- Benchmarks compare the same audio, segmentation settings, hardware and workload;
  record cold startup and warm operation separately, and test both audio channels
  while the meeting app and optional local reasoning are active.
- Count meaning-changing errors (negations, names, numbers, technical vocabulary),
  transcript delay and queue growth, memory pressure, and sustained-session behavior.
- Local network servers, rented infrastructure, multilingual setup, and web-search
  tools remain separate future capabilities; this form does not imply they exist.

### Sources and glossary

- [Whisper models and language comparisons](https://github.com/openai/whisper#available-models-and-languages): English-only variants tend to help most at tiny/base sizes; the advantage decreases at small/medium sizes. Published speed figures are not measurements on our Mac.
- [whisper.cpp model catalog](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md): file sizes and available multilingual/English variants.
- MVP: minimum viable product.
- UI: user interface. UX: user experience.
- IPC: inter-process communication, the boundary between desktop interface and main process.
- AI: artificial intelligence. Q4: approximately four-bit weight quantization.
- MiB/GiB: mebibytes/gibibytes, binary file-size units.

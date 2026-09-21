# Session context — local setup

## User intent and the correction that governs continuation

The user reported that `docs/runtime-binary-distribution-plan` had merged and asked
for something practical: local setup, setup scripts, their artifacts and "Ollama,
etc." so they could use the system.

The agent inspected the repository and found that the implemented local backend
was llama.cpp, not Ollama. It asked whether the user wanted Whisper + Gemini,
fully local operation, or an Ollama integration. The user chose **fully local**,
said that this was the model/stack they already had, and said they would add their
own Gemini key; no Gemini setup was needed.

The agent interpreted this as permission to implement, install and verify. It
made the changes below. The user then corrected that interpretation: they had
wanted **documents with verdicts**, not code changes. When the agent offered to
revert, the user explicitly instructed it to **leave everything as it is, put all
context into documents, and provide a prompt for another session**.

Consequently:

- Retaining the working tree is authorized; further feature implementation is not.
- Do not revert, delete installed files, or silently "finish" the distribution plan.
- Treat the next task as a documented review with evidence and verdicts.
- Preserving ADR-0014 does not mean the owner reviewed or accepted every new
  architectural choice in it.
- Speak Spanish with the user. Repository artifacts and the reusable continuation
  prompt are in English, per the project's language conventions.

## Baseline that was actually present

The working directory was
`/Users/cristiansotomayor-m5-pro/Documents/Workspace/Personal/invisible-assistant`.
The branch was `main`, clean, at `fdd7217`, the merge of PR #48. Its preceding
commits were `56d9173` (distribution plan) and `43fd5fe` (distribution specification).

That merge contained **planning documents**, not the Stage 2 producer pipeline,
runtime catalog, R2 publication, engine-download IPC or Settings install controls.

Existing code already included:

- A Whisper source-build/setup shell script and an in-app Whisper **model** downloader.
- A fixed runtime/model layout under Electron `userData`.
- A llama-server process lifecycle implementation and an OpenAI-compatible local
  streaming provider, plus local/confidential routing policies.
- A language-model catalog with Phi-3.5 Mini and Llama 3.1 8B, both unverified.
- Settings/list/availability UI for language models, but no in-app LLM downloader.

Two independent blockers prevented local reasoning: no verified/installable
catalog model, and production composition always passed
`localReasoningBaseUrl: null`. Placing a binary on disk alone would not fix both.

## Machine facts observed during the session

- macOS arm64, 24 GiB unified memory; the environment identifies an M5 Pro machine.
- Approximately 768 GiB disk space available at initial inspection.
- Bun was already installed: CLI reported **1.4.2**. Root `packageManager` declares
  **bun@1.3.4**; the session did not change that declaration or validate a second Bun version.
- Homebrew and CMake **4.4.3** were already installed.
- Homebrew llama.cpp **0.4.0**, build **10809**, commit **5266f24da** was already
  installed. It was inspected, not copied into the final app runtime.
- Ollama was not found on PATH and was not installed or integrated by this session.
- The existing development app data directory was
  `~/Library/Application Support/desktop`; existing profiles/settings/sessions
  were not imported, deleted or rewritten by the setup.

## What the agent implemented

### Installation and diagnostics

`local-setup.ts` provides root/desktop `setup:local` and `doctor:local` commands.
It defaults to the development package name's data directory, accepts an absolute
`--user-data`, and reads model metadata from the application's catalogs. It uses a
directory lock for its top-level installation, checks final weights, resumes curl
downloads, verifies partial files and renames only verified model files.

The old Whisper script was hardened with argument validation, existing-model hash
checks, bounded build parallelism, explicit embedded Metal shaders, staged binary
installation and `--rebuild`. Its runtime pin now comes from the locator.

A new llama script builds upstream **b10865** into the same fixed layout. It uses
static libraries, embedded Metal shaders, no web UI provisioning and no OpenSSL.
Its pin comes from the locator; the unused old `0.4.0` layout label was replaced.

The complete Phi-3.5 Q4_K_M file was downloaded and measured. Its catalog entry is
now verified with a pinned Hugging Face repository revision, bytes and SHA-256.
Llama 3.1 remains unverified and is not installed by this setup.

### Production runtime connection

`registerLocalReasoning` is composed in `src/main/index.ts`. It exposes a managed
`ProviderPort`, rather than starting a permanent daemon or exposing a new renderer
API. The existing local provider handles HTTP/SSE messages.

On each local streamed request:

1. Resolve the requested catalog entry and reject an unverified model.
2. Wait in a shared serial queue. An aborted waiter releases its slot without
   overtaking the current owner or starting a child.
3. Start one llama-server with the model's fixed path, an ephemeral loopback port,
   an 8192-token context, and cancellation connected to the request and shutdown.
4. Stream through the existing local adapter.
5. Stop the child and release the queue in `finally`, including early iteration exit.

Ask, Explain, Recap and digest reuse the provider routing path. Startup invokes
the existing identity-checked orphan cleanup. Quit aborts Ask/Recap and the managed
local subsystem and waits alongside transcription cleanup. Model availability
uses the actual profile catalog override when one exists, otherwise the selection.

The factory remains behind the existing confidential routing gate. A confidential
profile forces local reasoning even if the requested/global mode is Gemini.
There is no new automatic cloud fallback on a missing or failed local engine.

### Deadline adjustment and UI/documentation

The first real local Ask in Electron timed out at the existing 20-second
first-chunk budget. `runProviderStream` now receives the resolved reasoning mode
from Ask, Explain and Recap. Those local calls get **90 seconds to the first chunk**
and **120 seconds overall**; cloud calls retain **20 seconds / 120 seconds**.
The local readiness loop still has its own default 60-second startup limit.

These are stream-wrapper deadlines, **not a proven universal deadline for every
digest operation**. Digest execution should be assessed independently in review.

Settings copy in English and Spanish now points to developer setup rather than
claiming every model is unmeasured. No automatic settings changes were added:
the ordinary global reasoning default remains Gemini, and local Recap is a
separate preference. The developer must select local operation in the UI.

## Decisions recorded, not independently approved

ADR-0014 records a minimal request-owned runtime instead of a warm resident cache,
an 8192-token context, source-built engines instead of copying Homebrew's binary,
and the larger local first-chunk budget. These are implementation choices made by
the agent while it believed execution was requested. They require a verdict in
the next review; the user did not explicitly approve their detailed design.

The principal tradeoff is repeated loading: even sequential recap chunks restart
the model. The successful Electron math-question run took approximately 29 seconds
including app startup and teardown. That is not an isolated first-token measurement
or evidence that interactive latency is acceptable for the owner.

## Boundaries preserved

No new packages, Ollama backend, arbitrary-path renderer API, cloud credentials,
R2 resources, GitHub writes, signing/notarization pipeline, release catalog,
in-app engine installer or local vision capability was introduced.

The user has not reported a real conversation test of this setup. Automated
transcription used the existing synthetic WAV fixture. Local model responses were
checked for functional success, not scored for usefulness, correctness or Spanish
quality. The [verdict document](verdicts.md) separates these claims explicitly.

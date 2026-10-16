# Phase 11 (local models) — research findings

> **Historical (checked 2026-10-16). This research is not a description of the app.** Open
> decision O1 is closed (ADR-0012), engines ship inside the app (ADR-0024), and Whisper was removed
> in favour of Parakeet (ADR-0025, ADR-0022). The Whisper findings below no longer apply; the local
> LLM findings fed ADR-0014 and ADR-0015. Current description:
> `apps/documentation/src/content/docs/desktop/transcription-engines.mdx` and
> `transcription-pipeline.mdx`. The "not yet closed" and "nothing implemented" lines below are stale.

> **Status: research, not yet an approved design** (2026-09-04). This document
> captures verified findings from a brainstorming session on Phase 11 (local
> Whisper transcription + local LLM reasoning). Open decision O1 (native
> binary hosting, `docs/execution-plan.md` §8) is **not yet closed** — see
> "Open decision" below. Nothing here has been implemented.

## Why this exists

The user asked to understand what "Language model" and "Transcription" mean
in the local-AI setup screen of the prior implementation
(`cheating-daddy-cris`), what the new app (`apps/desktop`) already has toward
that, and whether `@tanstack/ai` can drive a local model. This is the record
of that investigation, so the next session does not re-derive it.

## Gap analysis: what the two target screens need vs. what exists today

### Screen 1 — model/session setup

| Element                                             | Prior app (`cheating-daddy-cris`)                     | `apps/desktop` today                                                                     |
| --------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Profile picker                                      | yes                                                   | yes, in the Overlay tab, before Start                                                    |
| "Language model" card (catalog + download progress) | yes                                                   | no — only a `<select>` labelled "Local model (not built yet)" in Settings                |
| "Transcription" card (Whisper model catalog)        | yes                                                   | no — only a `<select>` labelled "Local Whisper (not built yet)"                          |
| Start Session                                       | starts audio, local servers, and the session together | only creates a session folder; audio capture is started separately from the Capture card |
| "Use own API keys"                                  | yes                                                   | yes — Gemini key in Settings, stored via `safeStorage`                                   |

### Screen 2 — live session

| Element                                 | Prior app            | `apps/desktop` today                                                                                                                  |
| --------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| MIC / SYS level meters                  | yes                  | yes, real audio, both channels                                                                                                        |
| `ME` / `THEM` speech bubbles            | yes                  | the rendering component exists (`ThreadView`) but never receives a `speech` event — nothing produces one                              |
| Timer, "Ready — listening", End session | yes                  | a static "session active" label + Close button; no timer, no listening state                                                          |
| "Ask something"                         | yes, wired to Gemini | wired to Gemini/TanStack AI end to end, but never exercised against a real network call (no API key existed in the build environment) |
| "Analyze screen"                        | one action           | split into two: a manual screenshot button, then Ask with the screenshot attached                                                     |

**Root cause of the gap:** `docs/execution-plan.md` built the live-thread UI
(Phase 7) and session persistence (Phase 9) on top of a placeholder event
log that nothing ever fills, and deferred the actual transcription/reasoning
engines to Phase 11 — the last phase, gated on open decision O1 (binary
hosting, see below). The meters move and the thread renders; nothing
currently produces the `speech` events that would populate it.

**What's missing, in dependency order:**

1. **Audio → PCM.** The renderer today only feeds captured audio into an
   `AnalyserNode` for the level meter (`use-capture.ts`); no raw PCM leaves
   the renderer.
2. **PCM → VAD.** `packages/overlay-core/src/vad.ts` is fully built and
   tested (per-channel voice-activity segmentation, D5/D22) but has no
   caller wiring real audio into it yet.
3. **VAD segment → local Whisper.** No transcription engine exists in this
   build.
4. **Transcript → thread.** `transcript-filter.ts` (hallucination filtering)
   and `echo-filter.ts` (D23) both exist and are tested, but nothing calls
   them because there is no text to filter yet. Once there is, wiring a
   `speech` event through `SessionManager.eventLog` is the same path
   `thread.ipc.ts` already uses for `screen` events.
5. **Local LLM behind the provider port**, so `localReasoningAvailable`
   (hardcoded `false` in `src/main/index.ts`'s `bootstrap()`) can become
   real and the confidential hard stop (D13, `confidential-policy.ts`) stops
   refusing every confidential profile.
6. **"Local models" settings UI** — the two independent controls
   `09-reimplementation-reference.md` §9 specifies (transcription model,
   reasoning model), each with selection, disk state, progress, startup
   error, and "will this be used next session."

## What each model does (plain terms)

Two independent jobs, opposite cost profiles (D14):

| Model                                  | Input                                 | Output    | Runs                                                   |
| -------------------------------------- | ------------------------------------- | --------- | ------------------------------------------------------ |
| Transcription (Whisper)                | PCM audio, per channel                | text      | continuously, on every VAD-closed speech segment       |
| Reasoning (LLM — Gemini or local Qwen) | stable prefix + transcript + question | an answer | only on explicit Ask, and once on session-close digest |

The speaker label (`me` vs `them`) is never inferred by either model — it
comes from which physical channel (microphone vs. system audio) produced the
segment (N5/D6, "channel labelling, not diarisation").

## Machine-specific findings (this development machine)

Apple M4 Pro, 24 GB RAM, macOS 26.5.1.

- No local AI runtime installed: no `ollama`, `llama-server`, `whisper-server`,
  `whisper-cli`.
- **5.2 GB of models already on disk** from the prior app's config directory
  (`~/Library/Application Support/cheating-daddy-config/`), reusable since
  they are third-party artifacts (whisper.cpp is MIT, Qwen is Apache-2.0),
  not code copied from the prior app itself (ADR-0002 governs code/tests/
  prompts, not independently-licensed model weights):
  - `models/whisper/ggml-large-v3-turbo.bin` (1.5 GB)
  - `models/whisper/ggml-small.en.bin` (465 MB)
  - `models/llama/unsloth/Qwen3.5-4B-GGUF/Qwen3.5-4B-Q4_K_M.gguf` (2.6 GB) +
    its `mmproj-BF16.gguf` (644 MB)
  - **Not reusable:** `binaries/llama-server-macos-arm64` (12 MB) — a
    prior-app binary, out of bounds per ADR-0002 rule 5.
- Recommended default: `large-v3-turbo` for transcription (multilingual,
  covers English and Spanish, already the D4/D21 default) and Qwen3.5-4B Q4
  for reasoning (0.8B, the screenshot's "Fastest" preset, is too weak to
  ground answers over notes + a real transcript). Estimated resident memory
  with both loaded alongside Meet/Chrome: ~13–15 GB of 24 GB, leaving
  headroom; an 8B model would leave less but still fits.

## Verified: `@tanstack/ai` can drive both local engines

### Local LLM — yes, via an official adapter

`@tanstack/ai-openai`'s `./compatible` sub-export (`openaiCompatibleText`)
accepts an arbitrary `baseURL` against an OpenAI-compatible chat endpoint —
confirmed directly from the installed package's type declarations
(`OpenAICompatibleTextConfig { baseURL: string; apiKey: string; api?: 'chat-completions' | 'responses' }`).

`llama-server` (from the `llama.cpp` project) exposes exactly that contract:
a documented `POST /v1/chat/completions` with streaming and OpenAI-style tool
calling, plus a `GET /health` readiness endpoint (`503` while loading the
model, `200 {"status":"ok"}` once ready) — confirmed against the upstream
`tools/server/README.md`.

```ts
import { chat } from "@tanstack/ai";
import { openaiCompatibleText } from "@tanstack/ai-openai/compatible";

const adapter = openaiCompatibleText("qwen3.5-4b", {
  baseURL: "http://127.0.0.1:8081/v1",
  apiKey: "local", // llama-server does not check it; the type requires a value
  api: "chat-completions",
});

const stream = chat({
  adapter,
  systemPrompts: [stablePrefix],
  messages,
  tools: [searchProfileNotesTool],
});
```

```sh
llama-server -m Qwen3.5-4B-Q4_K_M.gguf --host 127.0.0.1 --port 8081 -ngl 99 -c 32768
```

This slots into the existing `ProviderPort` seam
(`packages/overlay-core/src/provider-port.ts`) exactly like
`gemini-provider.ts` does today — a new file implementing the same port,
nothing else in the app changes. `@tanstack/ai-ollama`'s `createOllamaChat`
is the equivalent path if Ollama is chosen instead (see options below).

### Local transcription — yes, but needs a small adapter we write

`@tanstack/ai` ships a real transcription activity
(`generateTranscription`) and a `TranscriptionAdapter` contract
(`kind: 'transcription'`, `transcribe(options): Promise<TranscriptionResult>`)
— confirmed in the installed package's `dist/esm/activities/generateTranscription/`.
The only _published_ transcription adapter is `@tanstack/ai-openai`'s
`createOpenaiTranscription`, and it is hardcoded to OpenAI's own model names
(`whisper-1`, `gpt-4o-transcribe`, …) and endpoint shape — it cannot point at
`whisper-server`.

`whisper-server` (from `whisper.cpp`) speaks its own contract instead: one
`POST /inference` endpoint taking multipart form data (`file`, `response_format`,
`temperature`, `prompt`, …) — confirmed against the upstream
`examples/server/README.md`. It is not OpenAI-API compatible, so a small
adapter of our own against `TranscriptionAdapter` is needed (~60 lines,
matching the size and shape of `gemini-text-adapter.ts`, which already does
this same "hand-write an adapter against the vendor's real documented shape"
job for Gemini):

```ts
class WhisperServerAdapter extends BaseTranscriptionAdapter<"large-v3-turbo"> {
  readonly name = "whisper-server";
  async transcribe({ audio }: TranscriptionOptions) {
    const form = new FormData();
    form.append("file", new Blob([audio]), "segment.wav");
    form.append("response_format", "json");
    const res = await fetch(`${this.config.baseUrl}/inference`, { method: "POST", body: form });
    const { text } = await res.json();
    return { id: this.generateId(), model: this.model, text };
  }
}
```

**Conclusion: nothing blocks using `@tanstack/ai` for either engine.** Local
LLM reuses an official adapter; local Whisper needs one small adapter we
write, the same pattern the Gemini integration already established.

> **Correction (2026-09-04, design review round 1).** The Whisper half of
> that conclusion holds only if Whisper's `no_speech_prob` (D25's filter
> input) can pass through TanStack's activity. Verified against the
> installed package: `generateTranscription()` returns the fixed
> `TranscriptionResult` shape, which has no provider-metadata field, and its
> per-segment `confidence` means transcription confidence — a different
> quantity. Carrying `no_speech_prob` would mean overloading `confidence` or
> an untyped cast, both rejected in review. **v1 therefore calls
> `whisper-server` directly behind the product-owned `TranscriptionPort`;
> TanStack stays in the reasoning path.** See
> `2026-09-04-live-transcription-pipeline-design.md` §3 for the decision and
> what would reopen it. Two further findings from the same review, both
> verified in `server.cpp` at tag v1.9.2: the server's default `language` is
> `"en"` and autodetection requires sending `language=auto` explicitly; and
> a `GET /health` route exists (200 ready / 503 loading), which the README
> read above did not list.

## Why these run as separate server processes, not in-process

Both engines are C++ with Metal acceleration; Node cannot load them directly
without compiling a native module into Electron. Running them as local HTTP
servers keeps the model loaded once, in its own process, and lets the app
talk to it over `fetch()` — the same shape `gemini-provider.ts` already uses
for a remote model, just pointed at `127.0.0.1`. This is also where the prior
app failed operationally: four orphaned `whisper-server`/`llama-server`
processes (~1.7 GB each) were found still running after the app had been
closed, because process lifecycle wasn't tied to app lifecycle. Correct
startup/readiness-wait/shutdown handling is part of this work, not an
afterthought.

## Open decision O1: where the binaries come from

The prior app downloaded `whisper-server`/`llama-server` binaries from
`sohzm/cheating-daddy`'s own GitHub releases — explicitly excluded, this app
cannot point at another project's release assets (`09-reimplementation-reference.md`
§9). Three options were evaluated, with Homebrew formula sources fetched and
read directly rather than assumed:

| Option                                                            | What it looks like                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Verified findings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A — Build our own binaries, host or vendor them** (recommended) | A `scripts/setup.sh`-style build once per platform (clone whisper.cpp + llama.cpp at pinned tags, `cmake` with Metal, 2–3 minutes), output placed where the app looks for it. Models still downloaded by the app with SHA-256 + resumable transfer, same as the prior app's `download-plan.js` concept, rewritten fresh (clean-room rule 4). Once there are other users, the same built binaries get hosted on our own release channel with checksums — the "where do I find the binary" lookup is one small, swappable function, so this doesn't need to be redesigned later. | `brew install llama.cpp` **does** install `llama-server`. `brew install whisper-cpp` does **not** install `whisper-server` — its formula passes `-DWHISPER_BUILD_SERVER=OFF` and only installs `whisper-cli` (which reloads the 1.6 GB model on every call — unusable for a live session). whisper.cpp's own GitHub releases ship no macOS binaries at all (Windows/Linux/CUDA only). So Homebrew alone does not solve this for Whisper; a from-source build is the only path found that produces a usable `whisper-server` on macOS. |
| **B — In-process native module**                                  | e.g. `node-llama-cpp` for the LLM (ships prebuilt binaries, documented Electron support).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Would be this app's first native module (asar unpacking, code-signing implications) and covers only the LLM half — no equivalently mature in-process package was found for Whisper, so option A or C would still be needed for transcription. Two different techniques for two engines.                                                                                                                                                                                                                                               |
| **C — Ollama for the LLM only**                                   | `brew install ollama` / the Ollama app; the app talks to `http://127.0.0.1:11434`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Comfortable for the LLM, has an official `@tanstack/ai-ollama` adapter, but is an always-resident third-party daemon and does not transcribe — Whisper still needs option A regardless.                                                                                                                                                                                                                                                                                                                                               |

**Closed on 2026-09-05 by ADR-0012** (`docs/adr/0012-local-runtime-binaries.md`):
option A in two stages — own-built binaries from pinned upstream tags for
local development now, own-channel distribution with checksums and signing
before any external release. Ollama stays a possible backend for the
local-reasoning sub-project (Plan 4) without reopening this decision.

## What was deliberately not read

`cheating-daddy-cris/src/`, `test/`, and `tools/` were **not** opened,
listed, or grepped during this research, per ADR-0002 rule 3 (clean-room
policy) — including the user's own since-added Gemini wiring and bubble UI
in that repository, which the user asked to "take" but which still lives in
files ADR-0002 puts out of bounds without an explicit amendment. Everything
in this document about that prior app's behaviour comes from screenshots the
user shared in chat and from `cheating-daddy-cris/documentation/` (an
explicitly permitted input).

## Suggested decomposition (not yet a plan)

Once O1 is closed, the natural sub-projects, each independently specced and
verified:

1. **Audio pipeline** — renderer PCM extraction → VAD → segments in the main
   process, no engine yet. Verifiable with a per-channel segment counter.
2. **Local transcription** — binary/model localization, process lifecycle,
   verified download, the `WhisperServerAdapter`, wiring a real `speech`
   event into the thread. This is where `ME`/`THEM` bubbles start working.
3. **Local reasoning** — `llama-server` (or Ollama) behind the provider
   port, `localReasoningAvailable` becomes real. Independent of (2) by
   design — using Whisper must never start the LLM (D14).
4. **"Local models" settings UI** — the two controls `09` §9 specifies.

ADR-0012, closing O1, needs to land before sub-project 2 starts. Sub-project
1 has no dependency on O1 and could start immediately.

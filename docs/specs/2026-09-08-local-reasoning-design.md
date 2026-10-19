# Local reasoning — design

> **Status (checked 2026-10-16):** Implemented, and now well past the "wiring only" state below: the LLM catalog has 4
> verified entries and 1 unverified (`apps/desktop/src/shared/models/llm-catalog.json`), the model
> tiers follow Qwen (ADR-0015), and local reasoning is request-owned (ADR-0014). Current
> description: `apps/documentation/src/content/docs/desktop/settings-and-memory.mdx` and `apps/documentation/src/content/docs/desktop/flow/settings.mdx`.

> **Status: implemented — the wiring only** (proposed 2026-09-08, implemented 2026-09-09, in the
> pull request that carries this line). Phase 11's reasoning half: the second of the "two
> independent controls" deliverable, and what makes `reasoningMode: "local-llama"` mean
> something. Plan 4 in the phase's own numbering. Every catalog entry ships marked unverified on
> purpose, so nothing here can actually download or run a model yet, and no task in this block
> starts `llama-server` from a session — both deliberately deferred. Record, gates and known
> gaps: the [archived "Phase 11 — Local reasoning" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--local-reasoning).

## Why this exists

Two things are true today and should not both stay true.

`reasoningMode` has had a `local-llama` value since Phase 8. Settings draws it, disabled, as
"not built yet". Nothing runs it.

And a `confidential: true` profile **forces** local reasoning — D13/D14, enforced in
`confidential-policy.ts`. Since local reasoning does not exist, that policy refuses:

> This profile is marked confidential and no local reasoning model is available in this build
> yet, so no cloud provider will be used for it. Nothing about this conversation was sent
> anywhere.

That refusal is correct and the promise it keeps is real. But it means confidential profiles
are a feature nobody can use. Building this is what unlocks them.

## What it is

A second local runtime, in the shape of the first.

Transcription already runs `whisper-server` as a child process: an ephemeral port, `/health`
polling before anything is submitted, identity-checked orphan cleanup, and a coordinated
quit. Reasoning gets the same treatment with `llama-server`, which ADR-0012 already covers —
that ADR is about **both** runtimes, and notes that llama.cpp exposes an OpenAI-compatible
API.

So the pieces are:

- **`llama-server` lifecycle**, mirroring `whisper-process.ts` rather than inventing a second
  way to own a child process.
- **A local `ProviderPort`** over that OpenAI-compatible API. `ProviderPort` is the seam the
  reasoning pipeline already talks to; Gemini is one implementation and this is the second.
  Nothing above the port changes — not `ask-session.ts`, not the payload, not the barrier.
- **A catalog of language models**, in the shape of the Whisper one, with a control in
  Settings that mirrors the transcription control exactly.
- **`localReasoningAvailable` becomes a real answer** instead of the hardcoded `false` in
  `index.ts`. `confidential-policy.ts` does not change at all — its own comment says it was
  built for precisely this: "kept as a real parameter, not hardcoded here, so Phase 11 only
  has to change what it passes in, never this policy."

## Images: it refuses, and says why

An Ask can carry a screenshot. Gemini reads it. A text-only local model cannot.

When an Ask carries an image and reasoning resolves to local, the answer is a refusal that
says a local model cannot analyse images, and offers the cloud as the alternative. It is
**never** answered by silently dropping the image — a confident answer about something the
model did not look at is the worst outcome available here, and it is indistinguishable from a
real one.

A vision-capable local model is a later catalog entry, not this plan. The catalog carries
what each entry can do so that adding one later changes data rather than code.

## The catalog

A second catalog file beside the Whisper one, sharing its entry shape: stable id, filename,
exact byte size, SHA-256, pinned source revision, licence, the runtime version it is known to
work with, and — new here — what the entry can accept, so the image refusal above is driven
by data.

Two catalogs rather than one because they are read by different things: each runtime's setup
script reads its own, and that single-source-of-truth property is what the last plan's test
exists to protect. What they share is the type and the validator, not the file.

**Every number in it is measured.** No size or digest is copied from a model card or a
README: whoever implements this downloads each file once, hashes it, records what they got,
and says in the plan's record how they got it. A wrong byte count is a progress bar that
lies, and a wrong digest is a download that can never succeed.

## What it does not include

- **The binary's distribution.** `llama-server` is an executable, so it carries exactly the
  same Stage 2 obligations as `whisper-server`: a release channel, signing under the app's
  identity, notarisation, and the entitlement review. Until then it comes from the same setup
  script, and ADR-0012 already names Homebrew's `llama.cpp` as an acceptable interim source.
- **Any change to how an Ask is assembled.** The payload, the cutoff, the barrier and the
  streaming are the same for both providers. If this plan finds itself editing
  `ask-session.ts`'s payload assembly, something has gone wrong.
- **A vision model**, per the decision above.
- **Guided setup** (Plan 3) and **translation** (Phase 12).

## What a person sees

Settings grows a **Language model** section beside the transcription one, built from the same
component shape: each catalog entry with its download size, whether it is on this machine,
Download / Cancel / Delete, and the selection that says which model the **next** session will
reason with. Disabled during a session, for the same reason and with the same words.

The engine's state is surfaced the way transcription's already is: a status line that says
what it is doing and what is wrong, never a spinner that implies progress it cannot see.

And `local-llama` stops being disabled in the reasoning-mode control.

## What must not regress

- **The confidential promise.** A confidential profile must still refuse rather than reach
  the cloud — now because the local model is missing or failed to start, rather than because
  local reasoning does not exist. The refusal keeps naming what was and was not sent.
- **One capture owner, one ask pipeline.** This adds a provider, not a second path through
  the app.
- **Every window stays invisible to screen capture.** Nothing here touches that, and nothing
  here may.

## Testing

- The lifecycle, against the real child: it starts, becomes ready, answers, and is gone
  afterwards — the same bar `whisper-process` is held to, including no orphan left behind.
- The port, against a local HTTP server rather than a live model: a streamed answer arrives
  as `ProviderStreamEvent`s, an error becomes an error event rather than a throw, and an
  abort stops it.
- The image refusal, asserted at the level where the decision is made, with a test that would
  fail if the image were silently dropped instead.
- `localReasoningAvailable` true and false, through the existing policy, proving a
  confidential profile is allowed in the first case and refused with the existing wording in
  the second. `confidential-policy.ts` itself gains no new test, because it gains no new
  behaviour.
- The catalog's numbers are validated the way Whisper's are, and its script keeps no second
  table.
- **No test asserts what a model replies.** What is testable is that a request was made, what
  it contained, and what came back as events.

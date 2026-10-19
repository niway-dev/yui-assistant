# ADR 0015 — Qwen3.5 tiered local reasoning models

- **Status:** accepted by the product owner (2026-09-21, "adopt Qwen by default",
  with high/medium/low tiers); implemented in PR #55 and present on `main`:
  `src/shared/models/llm-catalog.json` lists the three Qwen3.5 tiers first.
- **Amended by:** ADR-0060 (suggest the tier from the Mac's memory)
- **Date:** 2026-09-21

## Context

Phi-3.5 Mini (2024) was the only verified local reasoning model. A realistic
Ask was measured on an M5 Pro with 24 GB: a 2.2K-token bilingual transcript plus
a Spanish question. Phi took 10 s, held 5.3 GB of resident memory (its KV cache
alone is ~3 GB at 8K context) and rambled past the answer. The owner also wants a
choice that fits weaker laptops, because a meeting app and a browser already
compete for memory during calls.

## Decision

- Offer three verified Qwen3.5 Instruct Q4_K_M tiers, pinned to Bartowski
  revisions (see the provenance ledger):

  | Tier   | Model      | Disk    | Resident memory | Realistic Ask | Generation |
  | ------ | ---------- | ------- | --------------- | ------------- | ---------- |
  | low    | Qwen3.5 2B | 1.40 GB | 1.7 GB          | 1.5 s         | 68 tok/s   |
  | medium | Qwen3.5 4B | 3.01 GB | 3.6 GB          | 3.7 s         | 32 tok/s   |
  | high   | Qwen3.5 9B | 6.17 GB | 5.3 GB          | 6.4 s         | 18 tok/s   |

  Measured on the M5 Pro, standalone `llama-server` b10865, `-c 8192`, warm page
  cache. Resident memory is RSS, including the mapped weights. All three answered
  the Spanish Ask correctly and concisely; that is n=1, not a quality benchmark.

- **Default is the medium tier (4B)**: less memory and about 2.7× faster than
  Phi on the same Ask. The catalog's first entry is the default, so new installs
  and `setup:local` pick it up. An existing stored selection is not rewritten.
- Start `llama-server` with `--reasoning off`. Qwen3.5's template enables
  thinking on this runtime: every model spent its whole token budget on hidden
  reasoning and returned an empty answer. The provider streams `content` only.
- **Where the model is chosen (owner decision, 2026-09-21):** Settings holds the
  default local model. Home's "Answers" control lists Gemini and every verified
  local model by name and tier, for the session about to start. Models that are
  not installed are shown disabled — with a note that a local Ask will fail
  until it is, the same pattern the existing "no Gemini key" note uses. Start
  stays enabled either way; a session still transcribes without a working
  answer model. The choice is stored in the session's
  `SessionSettings.localReasoningModelId` and used by that session's Asks. It is
  never written back to Settings.
- **Model precedence (owner decision, 2026-09-21, post-review):** a profile's
  own `model:` override (D12) beats the session's Home choice, which beats the
  Settings default — three layers, checked in that order every time a
  provider is resolved (`resolveLocalModelId`/`resolveSessionOrSettingsModelId`,
  `reasoning-provider.ts`). A profile override only applies when it names a
  real local catalog entry; a stray Gemini id or typo on a profile falls back
  to the session's choice, not straight to the catalog default, so a person's
  Home pick is not silently discarded by an unrelated field. Home shows the
  override when it applies ("This profile answers with {model}"), so a
  session that answers with a different model than the one selected is never
  a surprise. `localReasoningModelId` arriving over `session:start` is
  validated against the catalog before the session record is written — an
  unknown id is rejected rather than silently running the catalog default
  while the record claims something else.
- **Digest and Recap keep using the Settings default**, not the session's
  choice: their resolvers have no access to the live session (see
  `session-manager.ts`). Under ADR-0014's lazy request-owned `llama-server`,
  this means a session answered by one tier (say, the 2B) triggers a digest on
  a different tier (the Settings default, say the 4B) — a second model load,
  not a reuse of the one already warm. Threading the session's model into
  Digest/Recap is tracked as a roadmap follow-up (see the local usability
  roadmap), not solved here.
- The catalog gains an optional `tier` field (`low` | `medium` | `high`), shown in
  Settings with the hardware it suits. Phi-3.5 stays verified as a fallback
  entry, and Llama 3.1 stays unverified.

## Alternatives rejected

- **Keep Phi-3.5:** slower, heavier and worse at stopping, per the measurement above.
- **Qwen3.5 0.8B as the low tier:** 0.58 GB, but not measured. 2B already fits
  8 GB machines. Revisit if a smaller target appears.
- **Newer Qwen generations (3.6, 3.8):** no sub-27B dense models were published.
- **Automatic tier selection by installed RAM:** deferred. It is a reasonable
  follow-up, but it needs available-memory rules measured during real calls.

## Consequences

- Downloading every tier takes ~10.6 GB; `setup:local` installs one model per
  `--llm-model`. In-app downloads remain unimplemented; see the local usability
  roadmap.
- Qwen3.5 models are multimodal upstream, but only text is wired (`accepts:
["text"]`); vision would need the projector file and provider work.
- Qwen's tokenizer used 1,836 tokens where Phi used 2,253 for the same
  transcript, so the 8K context holds about 20 % more conversation.
- **No migration of a stored selection:** a settings record that already
  names Phi-3.5 as `localReasoningModelId` is left exactly as it is — Phi
  stays verified for this reason (above), and the medium Qwen tier becomes
  the default only for a fresh install or a selection that resolves to
  nothing. Nothing rewrites an existing choice on upgrade.
- A session answered by a non-default tier triggers Digest/Recap on a second,
  different model load under ADR-0014's lazy runtime (see "Digest and Recap"
  above) — not measured as part of this change.

## Non-goals

A quality benchmark across languages, automatic RAM-based tier selection, a
resident model cache (see ADR-0014), and local vision.

## Reopening condition

Real-call measurements show the medium tier is too slow or too memory-hungry
alongside transcription and a meeting app, or a newer small model beats it on
the owner's own questions.

## Amendment (2026-10-16): status

The status line used to say PR #55 was not merged. The catalog on `main`
(`apps/desktop/src/shared/models/llm-catalog.json`) contains `qwen3.5-4b-instruct`,
`qwen3.5-9b-instruct` and `qwen3.5-2b-instruct`, followed by
`phi-3.5-mini-instruct` and `llama-3.1-8b-instruct`. The shipped default is the
catalog's first entry. The measurements above were not re-run in this pass.

## Amendment (2026-10-19): a suggestion by memory

ADR-0060 adds `minMemoryGb` to each tier (2B 8, 4B 16, 9B 24; catalog revision 4) and suggests the
largest Light or Balanced tier that fits the Mac's total memory. The rejected alternative above
("automatic tier selection by installed RAM") stays rejected: the app suggests and preselects on a
first run, and never rewrites a stored selection.

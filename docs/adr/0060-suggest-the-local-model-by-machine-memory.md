# ADR 0060 — Suggest the local model from the Mac's memory

- **Status:** accepted (2026-10-19, owner decision: "podamos obtener la ram de la máquina para
  recomendar modelos"). Implemented on `feat/recommend-local-model-by-ram`; covered by unit tests,
  not verified live on an 8 GB or 16 GB Mac.
- **Date:** 2026-10-19
- **Amends:** [ADR-0015](0015-qwen-tiered-local-reasoning-models.md) — its rejected alternative
  "Automatic tier selection by installed RAM: deferred". This ADR adds a suggestion, not automatic
  selection.

## Context

The local-only path is the demo: transcription with Parakeet and answers with a Qwen3.5 tier, with
no key and no cloud. ADR-0015 ships three tiers labelled by hardware ("Light — for 8 GB Macs",
"Balanced — for 16 GB or more", "Heavy — for 24 GB or more"), but the labels were copy only. The
app never read the machine's memory, so an 8 GB Mac was offered the 4B default (3.6 GB resident) on
a first run, next to a meeting app and Parakeet. The Settings section also carried a rule that it
never calls one model "recommended".

## Decision

1. **Each tier carries `minMemoryGb`** in `llm-catalog.json`: 2B 8, 4B 16, 9B 24 (catalog revision
   4). It is the single source for the fit check; the tier labels state the same numbers.
2. **The suggestion uses total physical memory** (`os.totalmem()`, read by `llm-models.ipc.ts`):
   the largest Light or Balanced entry whose minimum fits, or the lightest one when none fits.
   **Heavy is never suggested**: about twice as slow as Balanced, with no measured quality gain
   (ADR-0015). Marketed Mac sizes are read as binary gigabytes.
3. **`llmModels.list()` rows carry `suggested` and `machineMemoryBytes`.** Settings › Answers and
   the onboarding Local picker show "Suggested for this Mac's {memory}" on that row, and "Made for
   {needed} or more; this Mac has {memory}" on a row whose minimum does not fit. Nothing is
   disabled: a person may still pick a heavier model.
4. **A first run preselects the suggestion** in the onboarding Local picker. A pick made before the
   list answers wins, and a replay keeps the saved model. A stored selection is never rewritten
   (as in ADR-0015).
5. The Settings rule becomes: never a claim that a model is better or faster; the only suggestion
   allowed is this memory fact.

## Alternatives rejected

- **Free memory at the moment** (`os.freemem`, `vm_stat`): macOS fills memory with cache and
  compressed pages, so the number reads low and jumps between readings. It would suggest smaller
  models for no stable reason.
- **Selecting automatically, without a visible suggestion:** a 1.4–6 GB download the person did
  not choose, and the ADR-0015 reasons for deferring it still hold.
- **Suggesting Heavy on 24 GB or more:** slower answers for an unmeasured quality gain.
- **Disabling models that do not fit:** the minimums are not measured on 8 or 16 GB machines, so a
  hard block would rest on a guess.

## Consequences

- An 8 GB Mac starts on the 2B in onboarding; 16 GB and more start on the 4B, the same as before.
- The minimums are product judgement, not measurements: every number in ADR-0015 was measured on a
  24 GB M5 Pro. The 8 GB and 16 GB claims stay unverified until someone runs a real call there.
- Digest and Recap still use the Settings default (ADR-0015). On an 8 GB Mac that can load a second
  model next to the session's one; not changed here.

## Non-goals

Measuring memory during a call, automatic downloads of the suggested model, Intel Macs, and a
quality benchmark between tiers.

## Reopening condition

A real call on an 8 GB or 16 GB Mac shows the suggested tier does not fit next to Parakeet and a
meeting app, or a measurement shows Heavy's answers are worth its latency on large machines.

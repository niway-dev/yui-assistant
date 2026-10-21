# ADR 0068 — Answers run locally until the hosted cloud model ships

- **Status:** accepted (2026-10-21, owner decision: the hosted cloud model is not ready, so answers
  run on local models only and the cloud options show "Coming soon"). Implemented on
  `feat/desktop-cloud-answers-coming-soon`; covered by unit and component tests, not verified in the
  running app. **Superseded in part by
  [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) (accepted; implemented
  on `feat/answering-registry`, 2026-10-21; not verified in the running app):** the owner did not intend to close the person's own key; BYOK becomes available and only
  Yui's hosted Cloud stays "Coming soon". Decisions 3–7 survive in the forms ADR-0069 describes.
- **Date:** 2026-10-21
- **Suspends:** [ADR-0030](0030-openai-as-a-direct-reasoning-provider.md) and
  [ADR-0031](0031-anthropic-as-a-third-reasoning-provider.md) (OpenAI and Anthropic as selectable
  reasoning modes), and the selectable `gemini` mode of D14's reasoning axis. Their adapters and
  decisions stay; only the choice is closed.
- **Relates to:** [ADR-0018](0018-settings-are-remembered-and-owned-by-main.md) (main owns stored
  settings), [ADR-0019](0019-a-digest-resolves-against-its-own-session.md) (a digest uses its session's
  mode), [ADR-0053](0053-launch-pricing-and-question-allowance.md) and
  [ADR-0054](0054-an-account-for-every-mode.md) (Cloud and BYOC as launch modes).

## Context

The desktop app offers three places to answer: Yui's hosted Cloud, the person's own key for Gemini,
OpenAI or Anthropic ("Own key", BYOC), and a local model on the Mac. The hosted Cloud has no provider
behind it: onboarding already labelled its answers "simulated". The owner does not want the cloud
paths in front of people until the hosted model is ready. Own-key answers work in code, but they are
the developer path, and offering them while Cloud is "simulated" makes the first choice confusing.

Local answers are the one path that works end to end today. They are also clearly slower than the
cloud models, and they load the Mac's CPU and GPU: on a laptop that means heat and fans during a
call. People should hear that from the app, not discover it mid-call.

## Decision

1. **Answers run on local models only** until the hosted cloud model ships. One constant,
   `CLOUD_ANSWERS_AVAILABLE` in `apps/desktop/src/shared/types/ai.ts` (`false` outside decision 7), decides it, with
   `isAvailableReasoningMode` (`local-llama` always, a cloud mode only when the constant is `true`).
2. **Every place that chooses where answers run draws the cloud options disabled with
   "Coming soon"**: the onboarding Cloud and Own key cards, the Settings "Reasoning" and
   "Recap engine" selects, and the Gemini, OpenAI and Anthropic key rows (no key field and no Test,
   which is a real provider call; Remove stays for a key saved before). Home has no such control; it
   says "Cloud answers are coming soon." next to the local answers fact.
3. **A stored cloud mode becomes `local-llama`.** `settings-store.ts` reads a stored cloud
   `reasoningMode` or `recapReasoningMode` back as `local-llama` (`migrateReasoningMode`), and the
   next write stores it. The default was already `local-llama` (ADR-0018).
4. **Main refuses a cloud mode at every door:** `settings:update` rejects it, `session:start`
   rejects a `SessionSettings` that carries one, and `resolveReasoningProvider` refuses it before
   reading any key, so no cloud adapter is built whatever path asks. A digest of a session recorded
   on a cloud provider runs on this Mac with that session's local model, instead of failing on every
   "Summarize again".
5. **The app says local answers are slower** wherever the local engine is picked or shown: the
   onboarding Local card, Home's footer and Settings' language-model section, in English and
   Spanish: "Local models answer noticeably slower than cloud ones, and your Mac works harder while
   they do: it may get warm and the fans may spin up."
6. **The cloud code stays.** The provider adapters in `apps/desktop/src/main/ai/`, the Cloud and
   Own key screens and their tests remain; the tests run with the constant switched on through a
   test-only mock (`apps/desktop/src/renderer/src/test/cloud-answers.ts`).
7. **Developers can turn cloud answers back on, in development only** (owner decision,
   2026-10-21): `VITE_YUI_CLOUD_ANSWERS=on` in `apps/desktop/.env` makes the constant `true` when
   `import.meta.env.DEV` is `true`, which it never is in a packaged build. `VITE_` is the prefix
   electron-vite exposes to main and the renderer alike, so both read one value.

## Alternatives rejected

- **Delete the cloud providers and screens:** they work and are tested; rebuilding them when the
  hosted model ships would cost more than keeping them dark.
- **Hide the cloud options instead of disabling them:** the owner wants people to see that cloud
  answers are coming, and a missing option reads as a missing feature.
- **Keep Own key available while only hosted Cloud is paused:** the owner chose local-only until the
  hosted model is ready; Own key alone would still put a key form in a first run.
- **Refuse in the UI only:** a stored cloud value or an old renderer would still reach a provider.
  Main owns the settings (ADR-0018), so it enforces the rule.
- **Fail a digest for a session recorded on a cloud provider:** every "Summarize again" on an old
  session would fail with no way to fix it. Running it locally is the only answer that works.

## Consequences

- Every Ask, recap and digest runs on the local model. A Mac without a downloaded model cannot
  answer at all, and the app already says how to fix that.
- A person who had chosen a cloud provider is moved to local on the next launch without a prompt;
  their saved key stays in `credentials.json` until they remove it.
- Answers are slower and the Mac runs warmer during calls; the copy says so instead of hiding it.
- ADR-0026 and ADR-0039 (the Gemini default and its fallback) and ADR-0038 (no cross-provider
  fallback) still describe the code; nothing reaches it until this is reopened.
- The pricing ADRs (0053) and the account ADR (0054) still name Cloud and BYOC as launch modes; this
  ADR does not change them, it only closes the choice in the desktop app for now.

## Non-goals

- Transcription: Gemini Live is a separate, already "not built" option, untouched.
- Building the hosted cloud provider, or deciding its model or price.
- Changing which local model is suggested or the default (ADR-0060, ADR-0015).

## Reopen when

The hosted cloud model ships. Then `CLOUD_ANSWERS_AVAILABLE` becomes `true` in every build, the onboarding goes
back to Cloud preselected, the "Coming soon" copy goes, and ADR-0030 and ADR-0031 return to their
own Status lines.

## Amendment (2026-10-21): implemented in part by ADR-0069

[ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) is implemented on
`feat/answering-registry`, so this ADR is superseded in part in the code too: decision 1 ("answers run
on local models only") and the part of decision 2 that closed Own key no longer hold, and
`CLOUD_ANSWERS_AVAILABLE`, `isAvailableReasoningMode` and `VITE_YUI_CLOUD_ANSWERS` (decisions 1 and 7)
are replaced by the answering tree and the development override `VITE_YUI_ANSWER_TIERS`. Decision 6's
Cloud wizard screen is retired: onboarding draws Cloud as a disabled tree card, so the account-status
panel (`CloudAccountStatus`, with its i18n keys) was deleted; git keeps it. The vendor adapters in
`apps/desktop/src/main/ai/` stay. What survives is the slow-and-warm note (decision 3), "Coming soon"
for Cloud, and the refusal in main of a choice the tree does not allow.

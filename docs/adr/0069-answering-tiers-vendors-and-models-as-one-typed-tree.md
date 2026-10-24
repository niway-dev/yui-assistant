# ADR 0069 — Answering is modelled as tiers, vendors, models and options, derived as one typed tree; BYOK is available

- **Status:** accepted; implemented on `feat/answering-registry` (2026-10-21); not verified in the running app. Proposed the same day (owner decision in the design
  conversation; recorded by `docs/specs/2026-10-21-answering-tiers-vendors-models-design.md`, backlog
  csdev19/invisible-assistant#235); before this branch `main` stored `reasoningMode` and gated every
  cloud choice on ADR-0068's `CLOUD_ANSWERS_AVAILABLE`. Amended 2026-10-21: `AnswerPreferences`
  gained `localModelId` (see Amendment). Amended 2026-10-24: it gained `byokVendor`, and Settings
  stores "Same as answers" as an absent `recap` (see Amendments).
- **Date:** 2026-10-21
- **Supersedes in part:** [ADR-0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md)
  — its decision 1 ("answers run on local models only") and the part of decision 2 that draws Own key
  and the key rows disabled. Its decisions 3–7 (migration, enforcement in main, the slow-answers copy,
  the kept cloud code, the dev override) survive in the forms described below. The rejected
  alternative "Keep Own key available while only hosted Cloud is paused" is now the decision.
- **Lifts the suspension of:** [ADR-0030](0030-openai-as-a-direct-reasoning-provider.md) and
  [ADR-0031](0031-anthropic-as-a-third-reasoning-provider.md): the OpenAI and Anthropic vendors are
  selectable again under BYOK, with the defaults those ADRs chose.
- **Relates to:** [ADR-0018](0018-settings-are-remembered-and-owned-by-main.md) (main owns settings),
  [ADR-0019](0019-a-digest-resolves-against-its-own-session.md) (a session keeps its own choice),
  [ADR-0038](0038-the-chosen-provider-is-the-only-provider.md) (no
  cross-vendor fallback; unchanged), [ADR-0040](0040-effort-and-time-budgets-per-request-kind.md),
  [ADR-0053](0053-launch-pricing-and-question-allowance.md) and
  [ADR-0054](0054-an-account-for-every-mode.md) (Cloud, Local and BYOK as the launch modes),
  [ADR-0070](0070-cloud-usage-is-metered-in-credits.md), [ADR-0071](0071-effort-is-a-model-option-chosen-per-request-kind.md),
  [ADR-0072](0072-the-answering-registry-doc-is-generated-and-checked.md).

## Context

The place where answers run is stored as one string, `reasoningMode`, with the values `gemini`,
`openai`, `anthropic` and `local-llama`. Three of them name a vendor and one names a tier, so the
string answers two different questions at once and cannot answer two others: which model, and with
which options. Every new model or vendor is a new enum value, a validator change, a settings
migration, an i18n key and an ADR.

ADR-0068 (2026-10-21) had to pause the person's own key to pause Yui's hosted Cloud, because one
boolean covers both. The owner did not intend that: Yui's hosted service is not ready, but bringing
your own key has worked since Phase 8 and is the developer path. The same day, the Settings
redesign (PR #230) drew two engine cards while onboarding drew three, because each surface derived
its options by hand from the same enum.

The owner's product intent is wider than today's four values: local models beyond the curated
catalog, Cloud credits that may let a person pick a heavier model, and other vendors' keys later.
All of that shares one shape — who pays, which API, which weights, which options — and T3 Code
(`pingdotgg/t3code`, MIT) models exactly that split: a driver kind, a configured instance, a model
slug per driver, and option descriptors (effort, thinking) declared by the model.

## Decision

1. **Four axes replace `reasoningMode`:** tier (`CLOUD`, `LOCAL`, `BYOK`), vendor (`YUI`, `GEMINI`,
   `OPENAI`, `ANTHROPIC`, `LLAMA_CPP`), model (an id inside a vendor) and model options (effort among
   them, ADR-0071). Each axis is an `as const` object with a type derived from it, an `*_INFO`
   record and a type guard, as the hub's `constants-pattern` describes. No TypeScript enum, no JSON.
2. **Tiers in that order, everywhere.** `CLOUD` is `coming-soon`; `LOCAL` and `BYOK` are `available`.
   BYOK offers the three vendors that have adapters, each with the one default model and the effort
   values already chosen (`gemini-3.8-flash`, `gpt-6.1-sol`, `claude-sonnet-5-5`; fallbacks as
   ADR-0026, 0030, 0031 set them). Nothing more is selectable until a later decision adds it.
3. **The allowed choices are a tree derived from the tier down**, by one pure function
   `allowedChoices(preferences, entitlement)` that every surface and every validator in main reads.
   Each node carries a status and an i18n message key, so each layer can block and explain. There is
   no enumerated matrix of combinations.
4. **Three statuses.** `available`: drawn, selectable, accepted by main. `coming-soon`: drawn disabled
   with its message, refused by main with the same message. `disabled`: not drawn, refused by main, a
   stored value migrated to the tier's default. A stored choice that points at a `coming-soon` node
   is **kept** in `AnswerPreferences` (it was valid when made, or will be) but **resolves to `LOCAL`
   with the default catalog model** for every request until the node is `available`; the surfaces
   draw the stored choice disabled with its message, so the person sees what they chose and why it
   does not run. A `disabled` vendor is simply absent from the tree, so BYOK may list vendors Cloud
   does not.
5. **Where it lives.** Types, constants, guards, the derivation and the migration are pure and go to
   `packages/domain/src/answering/`, because tiers are vocabulary the website shares (pricing,
   ADR-0053). `overlay-core` keeps the local model catalog (a download manifest), the resolution of a
   selection to a vendor port, the model chains and the timing table. The desktop imports
   `@invisible-assistant/domain/answering` only — never `packages/application`. `CLAUDE.md`'s import
   rule is amended accordingly.
6. **The stored shape is
   `AnswerPreferences { version, tier, vendor, modelId, options?, recap? }`,** where `recap` is a
   `{ tier, vendor, modelId }` of its own (recaps may run elsewhere than answers, ADR-0019; absent
   means "same as answers"): serializable, versioned, never carrying a key, a token or free text, so
   it can later sync to the account. Keys stay in `credentials.json`. A session copies it at start,
   as `SessionSettings` does today, and a digest resolves against its own copy (ADR-0019).
7. **Lossless migration.** `local-llama` → `LOCAL` / `LLAMA_CPP` / `localReasoningModelId`;
   `gemini`, `openai`, `anthropic` → `BYOK` / that vendor / its default model; absent or corrupt →
   `LOCAL` with the default catalog model; `recapReasoningMode` → the same mapping into `recap`. A
   value that maps onto a `coming-soon` node follows decision 4 (kept, resolves to `LOCAL`); one
   that maps onto a `disabled` node becomes the tier's default. Sessions stored in the old shape are
   read through the same function. A BYOK choice without a stored key is kept, with the "Key"
   hint, as today.
8. **Main enforces the tree at every door** (`settings:update`, `session:start`, provider
   resolution), as ADR-0068 decision 4 did for the boolean. A confidential profile still forces
   `LOCAL`.
9. **The development override becomes `VITE_YUI_ANSWER_TIERS=<tier>:<status>`**, DEV-only, marking
   the node `decidedBy: "dev-override"`. It replaces `VITE_YUI_CLOUD_ANSWERS` and is a no-op for a
   person until Cloud has a model.
10. **"Provider" leaves the code.** Bounded context _Answering_: tier, vendor, model, option.
    `ProviderPort` becomes `VendorPort`, `resolveReasoningProvider` becomes `resolveAnswerVendor`.
    The rename is mechanical and ships in its own PR after the registry lands; ADRs that name the old
    identifiers get a one-line dated amendment, never a rewrite.

## Alternatives rejected

- **Keep `reasoningMode` and add a second boolean for BYOK.** Fixes today's bug and reproduces it
  for the next vendor; the owner asked for the axes to be separate.
- **Three collections and an explicit JSON of allowed combinations** (the owner's first proposal).
  With four axes the matrix is hundreds of rows, a JSON is untyped, and "active" at which level is
  ambiguous (Cloud is an active tier with zero models). Derivation per node is what T3 Code does.
- **Model the tier as a property of the model.** The same `claude-sonnet-5-5` runs under BYOK (your
  key) and under Cloud (Yui's credits); what differs is where the credential comes from, which is the
  vendor's and the tier's business, not the model's.
- **Put the registry in `overlay-core` only.** The pricing page must say "Local and BYOK free, Cloud
  paid"; tiers are shared vocabulary. `packages/domain` already holds `PLAN_KINDS`.
- **Put it in `packages/application`.** The desktop would then see services and repositories it must
  not use; `domain` is the layer meant to be imported for types and constants.
- **Call the tiers "providers"** (the owner's first name for them). "Provider" already means the
  vendor adapter in 21 files of `main` and `overlay-core`; one word for two things.
- **Hide `coming-soon` nodes.** ADR-0068 chose to show that Cloud is coming, and the owner confirmed
  it; `disabled` exists for the cases that must not be seen.
- **Keep the migration lossy** (ADR-0068 decision 3). No release carried that build, so nothing is
  lost today, and the owner wants the chain of stored choices respected from here on.

## Consequences

- BYOK works again on the first build that ships this; Cloud stays a disabled card.
- `settings.json` gains `answers` (an `AnswerPreferences`) and drops `reasoningMode`,
  `localReasoningModelId` and the vendor half of `recapReasoningMode`; every stored session is read
  through the migration. `SessionSettings`, `AppSettings`, their validators, `settings-store.ts`,
  the fake API and the test fixtures change shape.
- `CLOUD_ANSWERS_AVAILABLE`, `isAvailableReasoningMode`, `migrateReasoningMode` and the test mock
  `withCloudAnswersSwitch` go; tests that used `shipCloudAnswers()` read the tree instead.
- The desktop depends on `@invisible-assistant/domain` (zod comes with it); `CLAUDE.md`'s rule and
  the stale line "this product's own pure domain package does not exist yet" are corrected.
- Onboarding, Settings › Answers, Home's footer and the Settings nav read one tree; the onboarding
  and Settings flow pages and the features docs are rewritten in the implementing PR.
- ADR-0030 and ADR-0031 return to their own Status lines once this ships.
- The rename (decision 10) touches about 21 files and several ADR amendments; it is scheduled, not
  part of the first PR.

## Non-goals

- Yui's hosted Cloud service, its gateway or its model.
- Syncing preferences to the account; only the shape is prepared.
- Custom local models or new vendors; the records carry the fields, nothing is added.
- Changing which local model is suggested or default (ADR-0015, ADR-0060).

## Reopen when

- Yui's hosted model ships: `CLOUD` becomes `available` with its first models and credit weights
  (ADR-0070), and the onboarding default is reconsidered.
- A second model is allowed under a BYOK vendor, or a new vendor's adapter lands: the node is added
  with a dated amendment here (expectation, options discarded).
- The website needs more than tiers from `domain/answering` (for example model names on the pricing
  page): the split between `domain` and `overlay-core` is reviewed.

## Amendment (2026-10-21): `AnswerPreferences` gained `localModelId`

Decisions 6 and 7 describe preferences as `{ version, tier, vendor, modelId, options?, recap? }`.
Implementing them showed that shape cannot hold the local model once the tier is not `LOCAL`: the
person's downloaded model was lost by the migration, and a BYOK user with a confidential profile
(which always answers on this Mac) answered on the catalog default instead of their model. The
preferences therefore carry one more field, `localModelId`: the local model used whenever answers run
on this Mac (the `LOCAL` tier, a confidential profile, or the fallback for a coming-soon choice).
`modelId` stays the chosen vendor's model, and `tier === "LOCAL"` implies
`modelId === localModelId`. The migration fills it from `localReasoningModelId` (or the catalog
default), and a stored session `answers` without it is rebuilt through the same function. Nothing else
in the decisions changes.

Decision 6's "absent `recap` means same as answers" also stands as written. A legacy file whose
`recapReasoningMode` maps to a valid selection migrates with an explicit `recap`, even when it equals
the main selection (a legacy `local-llama` for both keeps a local `recap`), so a later switch to Own
key never sends recaps to the cloud vendor. A stored valid `answers.recap` is kept the same way, and
choosing a recap in Settings stores it as chosen. "Absent means same as answers" holds only when no
recap was ever stored; a new Own key user's recaps then follow their vendor.

## Amendment (2026-10-21): a legacy file always gets an explicit recap; a stale recap model is corrected, not dropped

The first amendment above kept "absent `recap` means same as answers" for any file that never
stored a recap. Two cases of that rule sent recaps to a cloud vendor without a choice:

- A legacy file written before `recapReasoningMode` existed (or with an unreadable one) has a
  cloud `reasoningMode` and no recap, so after migration its recaps followed the vendor. On
  `main` the field's default was `local-llama`: a recap never spent cloud tokens unless chosen.
  The migration now gives every legacy file (one with `reasoningMode` or `recapReasoningMode`) an
  explicit `recap`: the stored one, else `LOCAL` on `localModelId`. Only a first run, with
  neither field, has no recap.
- A stored `recap` whose `modelId` was no longer valid (a retired catalog entry, or a local
  recap left behind when the local model changed in Settings) was dropped on read, unreported,
  so recaps silently followed the main selection. It is now corrected and reported in
  `migratedFrom`: a `LOCAL` recap follows `localModelId`, a `BYOK` recap takes the vendor's
  model. `withLocalModel` in the renderer moves a `LOCAL` recap with the local model, so the
  stored shape keeps the invariant too.

`describe()` in the migration no longer calls `String()` on an object, so a tampered value such
as `{"toString": 1}` reports as `object` instead of throwing and resetting every setting.

## Amendment (2026-10-21): decision 7's migration is retired; no one ever had the old shape

Decision 7 ("lossless migration") converted a `settings.json` or a session record written with
`reasoningMode`, `recapReasoningMode` and `localReasoningModelId` into `answers`. The owner
decided the same day to drop it: no build with the old shape ever reached a user, and the only
machine carrying it is the owner's own, where `answers` simply reads as the local default once.
`packages/domain/src/answering/migration.ts` is now `stored-preferences.ts`
(`readStoredAnswerPreferences`): the part that remains is not a migration but the read-back of a
stored `answers` against the registry and the catalog, correcting a stale field on its own and
reporting it as `settings.answers.corrected`. `SessionSettings` requires `answers`; a session
record without it is read as having no settings, so its digest resolves on the global
preferences. The earlier amendment's legacy-recap rule goes with it; "a recap is stored as chosen,
even when it equals the main choice" and "a stale recap model is corrected, not dropped" stand.

## Amendment (2026-10-24): `AnswerPreferences` gained `byokVendor`

The shape held the Own key vendor only while the tier was `BYOK`: a move to This Mac rewrote
`vendor` to `LLAMA_CPP`, so choosing Own key again had nothing to return to and landed on "the
first vendor with a stored key, else Gemini". A person on Anthropic with a Gemini key also stored
came back on Gemini (observed live in 0.4.0, 2026-10-24). The preferences therefore carry one more
optional field, `byokVendor`: the vendor Own key last ran on, kept while answers run elsewhere, absent
until Own key was ever chosen. Invariant: `tier === "BYOK"` implies `byokVendor === vendor`. The
read-back fills it from a `BYOK` selection written before the field existed (unreported), replaces
one that disagrees with a `BYOK` selection (reported as `answers.byokVendor`), and drops an unknown
value (reported). Settings, the wizard and the Own key card's status line read it through one
helper, `rememberedByokVendor`. Nothing else in the decisions changes.

## Amendment (2026-10-24): Settings offers recaps as "Same as answers" or "On this Mac"

The first amendment read "choosing a recap in Settings stores it as chosen, even when it equals the
main selection", through a select listing every engine. The Settings v2 design replaces that select
with a two-way control. "Same as answers" now stores **no** `recap`: decision 6's "absent means
same as answers" is exactly that choice, and a stored copy of the main selection went stale the
moment the main selection moved. "On this Mac" stores a `LOCAL` recap on `localModelId`, as before.
The read-back keeps a stored `BYOK` recap (it can only come from the earlier select); when it
differs from the answers, Settings presses neither option and names the vendor it runs on. The
legacy-file rule in the second amendment (a migrated file gets an explicit `recap`) is moot since
decision 7's migration was retired; "a stale recap model is corrected, not dropped" stands.

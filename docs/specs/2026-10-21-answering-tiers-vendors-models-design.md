# Answering: tiers, vendors, models and effort as one typed tree — design

**Status:** shipped on `feat/answering-registry` (2026-10-21), not yet on `main`; not verified in the
running app. Built: the registry and tree (§3, §4), the stored shape and lossless migration (§5), both
surfaces and Home's footer (§6), the generated reference page (§8). Not built: Yui Cloud itself (the
`YUI` vendor has no model), credit metering (§7, ADR-0070, still proposed; `creditWeight` exists in the
registry and no model sets it), editable effort (the wizard draws the two selects disabled with "Coming
soon"; Settings dropped them on 2026-10-24, ADR-0071's amendment), and the rename plan in §9 (its own later PR). One change to §5 as designed: `AnswerPreferences`
gained `localModelId` (2026-10-21), the local model used whenever answers run on this Mac, with
`modelId === localModelId` on `LOCAL`; without it a BYOK user with a confidential profile answered on
the catalog default and the migration lost their downloaded model (see ADR-0069's Amendment). A
second change to §5: it gained `byokVendor` (2026-10-24), the vendor Own key last ran on, kept while
answers run on This Mac so that Own key returns to it (ADR-0069's last amendment). The
body below stays as designed. Decision 7's lossless migration (§5) was retired the same day it
shipped: no user ever had the old shape (ADR-0069's last amendment). Backlog:
csdev19/invisible-assistant#235. Supersedes in part ADR-0068
and ADR-0053; amends ADR-0040.

## Summary (one minute)

The desktop app offers **three places to answer**, in the same order everywhere: **Cloud** (Yui's
hosted service, "Coming soon"), **Local** (this Mac) and **BYOK** (the person's own key). BYOK is
available from the first build with the three vendors that already have adapters (Gemini, OpenAI,
Anthropic), each with the one model and the effort values already chosen; only Cloud is closed. The
single `reasoningMode` string is split into **four axes with different lifecycles** — tier, vendor,
model, options (effort) — declared as `as const` constants in a new `answering` module of
`packages/domain`, and the allowed choices are **a tree derived from the tier down**, where every
node carries a status (`available`, `coming-soon`, `disabled`) and a message, so each layer can
block and explain. Effort is **a model option chosen per request kind** ("Short answers",
"Explanations"), not a global enum. Cloud usage is **metered in credits**, not questions, with a
refilling base bucket and a monthly overage. Stored settings and sessions migrate **losslessly**;
preferences are a serializable, secret-free object ready to sync later. A Markdown table of the
registry is **generated from the code and checked in `verify`**, so the docs cannot drift.

| #   | Decision                                                                                                                                                                             | Why                                                                                                                        | ADR                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | Four axes — tier, vendor, model, model options — replace `reasoningMode`; each is an `as const` object with a `*_INFO` record (hub `constants-pattern`)                              | Who pays, which API, which weights and how hard change on different schedules; one enum forces a migration for every model | 0069 (new)                                                         |
| 2   | Tiers `CLOUD`, `LOCAL`, `BYOK` in that order; BYOK `available` with Gemini, OpenAI and Anthropic; Cloud `coming-soon`                                                                | Owner decision 2026-10-21: BYOK was never meant to be closed; only Yui's hosted service is not ready                       | 0069 (new), supersedes part of 0068; lifts suspension of 0030/0031 |
| 3   | Allowed choices are a tree derived tier → vendor → model → options, with a status and message per node; never an enumerated matrix                                                   | 3 tiers × vendors × models × efforts is hundreds of rows nobody keeps right; T3 Code derives per node too                  | 0069 (new)                                                         |
| 4   | Node status is `available` / `coming-soon` (drawn disabled, with a message) / `disabled` (not drawn; main refuses it)                                                                | Three states with distinct UI and enforcement, instead of a boolean per feature                                            | 0069 (new)                                                         |
| 5   | The tree lives in `packages/domain/src/answering/` (types, constants, pure guards and derivation); `overlay-core` keeps the local GGUF catalog and the resolution to vendor ports    | Tiers are pricing vocabulary the web shares; domain holds only pure things; the desktop never imports `application`        | 0069 (new); amends the import rule in `CLAUDE.md`                  |
| 6   | `AnswerPreferences { version, tier, vendor, modelId, options }` is the stored shape: serializable, versioned, never a secret                                                         | It must migrate losslessly and later sync to the account; keys stay in `credentials.json`                                  | 0069 (new)                                                         |
| 7   | Stored settings and stored sessions migrate losslessly: `gemini` → BYOK/Gemini/default model, `local-llama` → LOCAL/`localReasoningModelId`; a missing value is LOCAL                | Owner: nothing chosen → Local; something chosen → kept; onboarding and Settings respect it                                 | 0069 (new); reuses 0018, 0019                                      |
| 8   | Effort is a per-model option; Settings and onboarding show "Short answers" (`low`) and "Explanations" (`high`) as selects with one choice until more are allowed                     | The choices come from the model (T3 Code's option descriptors); a model without effort shows "not adjustable"              | 0071 (new), amends 0040                                            |
| 9   | Cloud usage is metered in credits: each Cloud model declares a credit weight; a base bucket refills every N hours and an overage bucket refills monthly                              | A heavier model must cost more; T3 Chat's base/overage buckets are the reference                                           | 0070 (new), supersedes part of 0053                                |
| 10  | A Markdown table of the registry is generated from the code into `docs/reference/answering-registry.md` and `verify` fails when the committed file differs                           | The doc cannot lie; each registry change is also recorded as a dated ADR amendment with expectation and discarded options  | 0072 (new)                                                         |
| 11  | The development override becomes a per-tier status override (`VITE_YUI_ANSWER_TIERS=cloud:available`), DEV-only; replaces `VITE_YUI_CLOUD_ANSWERS`                                   | Keeps the mechanism the owner uses; a no-op until Cloud has a model                                                        | 0069 (new)                                                         |
| 12  | "Provider" stops being a word in the code: bounded context _Answering_ with tier / vendor / model / option; `ProviderPort` → `VendorPort`; the rename ships in its own PR afterwards | "Provider" means the adapter in 21 files and the tier in the owner's head; a mechanical rename must not mix with behaviour | 0069 (new)                                                         |

## Open questions

1. **Credit amounts and refill period.** The ADR fixes the unit and the shape; the numbers (bucket
   size, N hours, monthly overage, weight per model) wait for the hosted model and two weeks of real
   answers, as ADR-0053's calibration already said.
2. **Does entitlement enter the derivation now?** Decided yes as a parameter
   (`allowedChoices(prefs, entitlement)`) that today always returns "no restriction" (owner, 2026-10-21).
   What the Cloud tier does on exhaustion (ADR-0053 decision 5) is unchanged and not re-decided here.
3. **Which effort values are shown for a local model.** Local llama ignores effort today
   (ADR-0040); the selects show "Not adjustable for this model". Whether a thinking toggle appears for
   Qwen3.5 is a model-capability question for later.

## Out of scope

- Building Yui's hosted Cloud service, its gateway, its model or its price.
- Syncing `AnswerPreferences` to the account (the shape is ready; the transport is not designed).
- Custom local models ("bring your own GGUF"): the model record carries `source: "catalog" | "custom"`
  from day one, but `custom` entries are only ever added by Yui, with an adapter and a download source.
- New vendors (DeepSeek or others): the tree can list one as `coming-soon`; writing its adapter is a
  separate piece of work.
- Transcription: Parakeet and the "not built" Gemini Live option are untouched (ADR-0025, ADR-0017).
- The 0040 timing table and its invariant test: unchanged; only the effort axis moves.

## Failures this must protect against

- A cloud vendor is drawn as selectable but main refuses it (or the reverse): both read the same tree.
- A stored `reasoningMode` from before this change is read as "corrupt" and silently reset.
- A stored session's digest resolves against the wrong vendor after migration (ADR-0019).
- A `disabled` node is still reachable through a stored value, a stale renderer or `session:start`.
- A key or any secret ends up inside `AnswerPreferences`.
- The registry table in `docs/reference/` differs from the code and `verify` passes anyway.
- An effort value is sent to a vendor whose model does not accept it (ADR-0040 §2.1 table).
- A confidential profile answers on anything but LOCAL (`resolveReasoningMode` today).
- Two surfaces (onboarding, Settings) list the tiers in a different order or with different statuses.

---

## 1. The problem on `main`

`reasoningMode` is one string, stored in `settings.json` and in every stored session
(`SessionSettings.reasoningMode`, read by digests through ADR-0019). It names a vendor for cloud
and a tier for local, so:

- adding a vendor or a model means a new enum value, a validator change, a settings migration, an
  i18n key and an ADR;
- ADR-0068 had to pause BYOK to pause Cloud, because one boolean (`CLOUD_ANSWERS_AVAILABLE`)
  covers both; the Settings redesign (PR #230) then showed two cards where onboarding shows three;
- effort is a parameter chosen per call site (`ask-session.ts`: Ask `low`, Explain `medium`), with
  no place in Settings and no relation to what the model supports.

## 2. The four axes

| Axis    | What it answers         | Changes when                | Chosen by                                                      |
| ------- | ----------------------- | --------------------------- | -------------------------------------------------------------- |
| Tier    | who runs it, who pays   | the business does (rarely)  | the person, in onboarding and Settings                         |
| Vendor  | which API or runtime    | Yui writes an adapter       | the person, inside BYOK; Yui, inside Cloud                     |
| Model   | which weights           | monthly, as catalogs move   | the person (Local, BYOK); Yui or the person (Cloud)            |
| Options | how (effort, thinking…) | per model, per request kind | Yui's defaults per request kind; the person may override later |

Asymmetry that shapes the UI: in **BYOK** the credential is per vendor, so the person picks the
vendor first and then a model; in **Cloud** the vendor is Yui's concern and the person picks a
model; in **Local** the vendor is the bundled engine (llama.cpp) and the person picks a model from
the catalog.

## 3. The registry (`packages/domain/src/answering/`)

Illustrative shapes; names follow the hub's `constants-pattern` (object `as const`, type from it,
`*_INFO` record, type guard). No enum, no JSON.

```ts
export const ANSWER_TIERS = { cloud: "CLOUD", local: "LOCAL", byok: "BYOK" } as const;
export type AnswerTier = (typeof ANSWER_TIERS)[keyof typeof ANSWER_TIERS];

export const ANSWER_VENDORS = {
  yui: "YUI", // Cloud's gateway; no model behind it yet
  gemini: "GEMINI",
  openai: "OPENAI",
  anthropic: "ANTHROPIC",
  llamaCpp: "LLAMA_CPP", // the bundled local engine
} as const;

export const NODE_STATUSES = {
  available: "available",
  comingSoon: "coming-soon", // drawn disabled, with a message
  disabled: "disabled", // not drawn; main refuses it
} as const;

interface NodeInfo {
  status: NodeStatus;
  /** i18n key, never copy: the domain carries no English. */
  messageKey?: MessageKey;
  /** Where a status came from: a product decision (ADR), or a dev override. */
  decidedBy: `ADR-${number}` | "dev-override";
}

export const ANSWER_TIER_INFO = {
  CLOUD: { ...node, order: 0, vendors: ["YUI"], labelKey: "answering.tier.cloud" },
  LOCAL: { ...node, order: 1, vendors: ["LLAMA_CPP"], labelKey: "answering.tier.local" },
  BYOK: {
    ...node,
    order: 2,
    vendors: ["GEMINI", "OPENAI", "ANTHROPIC"],
    labelKey: "answering.tier.byok",
  },
} as const satisfies Record<AnswerTier, TierInfo>;

export const ANSWER_VENDOR_INFO = {
  GEMINI: {
    ...node,
    credential: "api-key",
    models: ["gemini-3.8-flash"],
    fallbackModels: ["gemini-3.5-flash-lite"],
  },
  OPENAI: { ...node, credential: "api-key", models: ["gpt-6.1-sol"] },
  ANTHROPIC: {
    ...node,
    credential: "api-key",
    models: ["claude-sonnet-5-5"],
    fallbackModels: ["claude-haiku-5-5"],
  },
  LLAMA_CPP: { ...node, credential: "none", models: "catalog" }, // ids come from overlay-core's LLM catalog
  YUI: { status: "coming-soon", credential: "account", models: [] },
} as const satisfies Record<AnswerVendor, VendorInfo>;

interface ModelInfo {
  vendor: AnswerVendor;
  source: "catalog" | "custom";
  options: readonly ModelOptionDescriptor[]; // e.g. { id: "effort", choices: ["low","medium","high"] }
  creditWeight?: number; // Cloud only (ADR-0070); absent elsewhere
}
```

The one function the app consults:

```ts
allowedChoices(prefs: AnswerPreferences, entitlement: Entitlement): AnsweringTree
```

It returns the tiers in order, each with its status, its vendors (each with status), their models
(each with status and option descriptors) and, for the current selection, the effective options per
request kind. Every surface — onboarding, Settings, Home, main's validators — reads this and nothing
else. `isSelectable(node)` is `status === "available"`.

Vendors with `status: "disabled"` are omitted from the tree, so BYOK can carry choices Cloud
cannot, and an unreleased vendor is simply not there.

### What stays in `overlay-core`

The local LLM catalog (`llm-catalog.json`: bytes, sha256, memory tiers, download URLs — a download
manifest, not vocabulary), `resolveAnswerVendor` (today `resolveReasoningProvider`) which turns a
selection into a `VendorPort`, the model chains and the timing table (ADR-0040). `overlay-core`
imports `@invisible-assistant/domain/answering`; `domain` imports nothing of the desktop.

### The import rule

`CLAUDE.md` says the desktop imports neither `packages/domain` nor `packages/application`. The
desktop will import **`@invisible-assistant/domain/answering` only** — types, constants and pure
functions — and never `packages/application` (services, repositories). `domain` depends only on
`zod`; the desktop bundles workspace packages from `devDependencies` (ADR-0001), so nothing changes
in packaging.

## 4. Statuses and the development override

| Status        | Drawn                            | Selectable | Main                          | Stored value                                                                                 |
| ------------- | -------------------------------- | ---------- | ----------------------------- | -------------------------------------------------------------------------------------------- |
| `available`   | yes                              | yes        | accepts                       | kept                                                                                         |
| `coming-soon` | yes, disabled, with `messageKey` | no         | refuses with the same message | kept; resolves to `LOCAL` / default model until `available`; drawn disabled with the message |
| `disabled`    | no                               | no         | refuses                       | migrated to the tier's default                                                               |

`VITE_YUI_ANSWER_TIERS=cloud:available` (DEV only, `import.meta.env.DEV`) overrides a tier's
status and marks it `decidedBy: "dev-override"`. It replaces `VITE_YUI_CLOUD_ANSWERS`. With BYOK
available it changes nothing a person can use until the Cloud tier has a model; it is kept because
the owner wants the switch.

## 5. Stored shape and migration

```ts
interface AnswerPreferences {
  version: 1;
  tier: AnswerTier;
  vendor: AnswerVendor;
  modelId: string;
  /** Effective options per request kind; absent means the model's default. */
  options?: { shortAnswer?: ModelOptions; explanation?: ModelOptions };
  /** Where recaps run (ADR-0019 keeps it independent); absent means "same as answers". */
  recap?: { tier: AnswerTier; vendor: AnswerVendor; modelId: string };
}
```

Stored in `settings.json` as `answers` (replacing `reasoningMode`, `localReasoningModelId` and
`recapReasoningMode`) and copied into each session at start, as `SessionSettings` already does.
Never contains a key, a token or free text.

Migration (`migrateAnswerPreferences`, in `domain`, pure, returns the mapping for the log):

| Stored before                   | Becomes                                                          |
| ------------------------------- | ---------------------------------------------------------------- |
| absent / corrupt                | `LOCAL` / `LLAMA_CPP` / `DEFAULT_LLM_MODEL_ID`                   |
| `local-llama`                   | `LOCAL` / `LLAMA_CPP` / `localReasoningModelId`                  |
| `gemini`, `openai`, `anthropic` | `BYOK` / that vendor / its default model                         |
| `recapReasoningMode`            | the same mapping, into `recap`                                   |
| a value on a `coming-soon` node | kept; resolves to `LOCAL` / default model until `available` (§4) |
| a value on a `disabled` node    | the tier's default                                               |

Sessions stored with the old shape are read through the same function at load (ADR-0019 keeps the
digest on its own session's choice). The ADR-0068 build already rewrote cloud choices to
`local-llama` on its next save; nothing can be recovered there, and no release carried it.

A BYOK choice with no stored key is kept, with the "Key" hint in the Settings nav, as today.

## 6. Surfaces

Both onboarding (`answers-step.tsx`) and Settings › Answers (`answers-section.tsx`, PR #230) draw
the tiers from `allowedChoices`, in `order`, with the same card component:

- **Cloud** — `coming-soon`: disabled card, tag "Coming soon", message from `messageKey`.
- **Local** — `available`: the language-model list (catalog), the slow-answers note (ADR-0068 d.5).
- **BYOK** — `available`: a vendor select (Gemini, OpenAI, Anthropic), the vendor's key row in its
  full form (field, Save, Test, Remove), the model select with one choice, and the two effort selects.

Below the cards, in both surfaces: "Short answers run at **low** effort; explanations go up to
**high**. You can change this later." with two selects, one choice each. Recap engine keeps its own
select (ADR-0019's independence) but lists tiers/vendors from the same tree.

Default on a first run: **Local**. Onboarding preselects it; no card is "Recommended".

## 7. Credits (ADR-0070)

Unit: **credit**. A Cloud model carries `creditWeight` (relative integer; the cheapest model is 1).
A question on a model of weight _w_ consumes _w_ credits once its first token reached the person
(ADR-0053 decision 4 unchanged). Two buckets, as T3 Chat: **base**, refilled every N hours, and
**overage**, refilled monthly. Exhaustion falls back to Local or BYOK and never cuts a live session
(0053 decision 5 unchanged). Numbers are provisional and set by the same calibration ADR-0053
already planned.

## 8. Docs that cannot drift (ADR-0072)

`scripts/answering-registry-doc.ts` renders tiers, vendors, models, statuses, `decidedBy` and
credit weights as Markdown between `<!-- generated:answering-registry -->` markers in
`docs/reference/answering-registry.md`. `bun run docs:answering` writes it; `verify` runs it with
`--check` and fails on a diff. The prose around the table (why) is hand-written and lives in the ADRs;
every registry change adds a dated `## Amendment` to ADR-0069 with the expectation and the options
discarded. Revisit the mechanism after the third registry change or on 2026-12-01, whichever comes
first.

## 9. Rename plan (after the registry lands, own PR)

| Today                                   | After                                            |
| --------------------------------------- | ------------------------------------------------ |
| `reasoningMode`, `REASONING_MODES`      | `AnswerPreferences`, `ANSWER_TIERS` / `_VENDORS` |
| `ProviderPort`, `*-provider.ts`         | `VendorPort`, `*-vendor.ts`                      |
| `resolveReasoningProvider`              | `resolveAnswerVendor`                            |
| `reasoningEffort` (call-site parameter) | `options.effort` per request kind                |
| "Answer engine" (UI)                    | "Where answers run"                              |

ADR texts are never rewritten; each ADR that names an old identifier gets a one-line dated
amendment pointing at the new one.

## 10. Sources and unverified claims

- Owner decisions, conversation of 2026-10-21 (recorded in csdev19/invisible-assistant#235).
- T3 Code contracts, `pingdotgg/t3code` (MIT): `packages/contracts/src/model.ts`
  (`ModelCapabilities.optionDescriptors`, `DEFAULT_MODEL_BY_PROVIDER`, `MODEL_SLUG_ALIASES_BY_PROVIDER`),
  `modelSelection.ts` (`{ instanceId, model, options }`), `providerUsageLimits.ts`
  (`ServerProviderUsageWindow`, `ServerProviderResetCredits`), `client-runtime/providerUpdateRequiredModels.ts`.
- T3 Chat metering: third-party description of a base bucket refilled every 4 hours plus a monthly
  overage, heavier models draining faster (iceberglakehouse.com, 2026-10). **Unverified against
  t3.chat itself**; used as shape, not as numbers.
- Hub: `conventions/constants-pattern.md`.
- Unleash, "Managing feature flags in your codebase": a central `as const` manifest of flags.

# Answering registry (tiers, vendors, models, options) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `reasoningMode` with a typed answering tree (tier → vendor → model → options) so Settings › Answers and onboarding draw Cloud ("Coming soon"), Local and BYOK from one registry, BYOK works again, effort is a per-model option per request kind, and a generated registry page is checked in `verify`.

**Architecture:** Pure vocabulary, registry, preferences, migration and tree derivation live in a new `packages/domain/src/answering/` module (no I/O, `as const` constants). `overlay-core` gains a small bridge from an `AnswerSelection` to today's `ReasoningMode` so the vendor ports and `createReasoningProvider` stay untouched (the rename is a later PR, ADR-0069 d.10). The desktop stores `AppSettings.answers: AnswerPreferences`, main enforces the tree at every door, and two shared renderer components (`TierCards`, `EffortFields`) are used by both surfaces.

**Tech Stack:** TypeScript, Bun workspaces, vitest (packages and desktop), `bun test` (root `scripts/`), React 19 + Testing Library (renderer), electron-vite, oxfmt/oxlint.

**Spec:** `docs/specs/2026-10-21-answering-tiers-vendors-models-design.md`; ADRs 0069, 0070, 0071, 0072.

## Global Constraints

- Branch `feat/answering-registry`, stacked on `feat/desktop-settings-redesign` (PR #230). Worktree `../ia-answering`.
- No TypeScript `enum`, no JSON registry: `as const` objects, a type derived from each, a `*_INFO` record, a type guard (hub `constants-pattern`).
- The domain carries no copy: only i18n `MessageKey`s. New keys go under `answering.*` in `packages/i18n/messages/en.json` and `es.json`, both files in the same commit.
- `packages/domain` imports nothing from `overlay-core` or the desktop. `overlay-core` may import `@invisible-assistant/domain/answering`. The desktop imports `@invisible-assistant/domain/answering` only, never `packages/application`.
- Tier order everywhere: `CLOUD` (0), `LOCAL` (1), `BYOK` (2). `CLOUD` is `coming-soon`; `LOCAL` and `BYOK` are `available`. BYOK vendors: `GEMINI` (`gemini-3.8-flash`), `OPENAI` (`gpt-6.1-sol`), `ANTHROPIC` (`claude-sonnet-5-5`), one model each, all `available`. `YUI` vendor: `coming-soon`, no models. `LLAMA_CPP`: `available`, models come from the local catalog.
- Statuses: `available` (drawn, selectable, accepted by main), `coming-soon` (drawn disabled with message, refused by main; a stored choice is kept and resolves to `LOCAL` + default catalog model), `disabled` (not drawn, refused, stored value becomes the tier's default).
- Effort per request kind (ADR-0040/0071): `shortAnswer` `low`, `explanation` `high`, `recap` `medium`, `digest` `medium`, `keyTest` `low`. Local llama has no effort option.
- Default on first run and for a missing/corrupt value: `LOCAL` / `LLAMA_CPP` / `DEFAULT_LLM_MODEL_ID`.
- `AnswerPreferences` never holds a key, token or free text. Keys stay in `credentials.json`.
- Dev override: `VITE_YUI_ANSWER_TIERS` (e.g. `cloud:available,byok:disabled`), applied only when `import.meta.env.DEV === true`. `VITE_YUI_CLOUD_ANSWERS` is removed everywhere.
- Every commit: conventional message, English, ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` when a Sonnet subagent authored it. Run `bunx oxfmt --write <files>` before committing.
- Docs change in the same PR (CLAUDE.md "Docs track the code"): Task 9.

## Review Focus

1. A session stored before this change (`settings.reasoningMode: "gemini"`, no `answers`) is digested after the upgrade → the digest resolves `BYOK` / `GEMINI` / `gemini-3.8-flash`, not local. Test in Task 5 (`session-manager.test.ts`).
2. A confidential profile with `answers.tier === "BYOK"` → every Ask resolves `LOCAL`; no vendor port is built. Test in Task 5 (`reasoning-provider.test.ts`).
3. `VITE_YUI_ANSWER_TIERS="cloud:nonsense,,byok"` → ignored entry by entry, never throws, no tier changes. Test in Task 3 (`tree.test.ts`).
4. `settings.json` carries `answers.vendor: "DEEPSEEK"` (a vendor not in the registry) → read as the `LOCAL` default and reported as `migratedFrom`. Test in Task 2 (`migration.test.ts`).
5. BYOK chosen with no key stored → the Settings nav still shows the "Key" hint and Home still warns before Start. Tests in Task 6a (`settings-page.test.tsx`) and Task 6b (`home-page.test.tsx`).

---

## File structure

| File                                                                                | Responsibility                                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `packages/domain/src/answering/tiers.ts`                                            | `ANSWER_TIERS`, `AnswerTier`, `isAnswerTier`                                                                              |
| `packages/domain/src/answering/vendors.ts`                                          | `ANSWER_VENDORS`, `AnswerVendor`, `isAnswerVendor`                                                                        |
| `packages/domain/src/answering/status.ts`                                           | `NODE_STATUSES`, `NodeStatus`, `isNodeStatus`, `isSelectable`                                                             |
| `packages/domain/src/answering/options.ts`                                          | `EFFORT_LEVELS`, `EffortLevel`, `REQUEST_KINDS`, `RequestKind`, `DEFAULT_EFFORT_BY_REQUEST_KIND`, `ModelOptionDescriptor` |
| `packages/domain/src/answering/registry.ts`                                         | `ANSWER_TIER_INFO`, `ANSWER_VENDOR_INFO`, `ANSWER_MODEL_INFO`, their types, `BYOK_MODEL_ID_BY_VENDOR`                     |
| `packages/domain/src/answering/preferences.ts`                                      | `AnswerSelection`, `AnswerPreferences`, `ANSWER_PREFERENCES_VERSION`, `isAnswerPreferences`, `defaultAnswerPreferences`   |
| `packages/domain/src/answering/migration.ts`                                        | `migrateAnswerPreferences` (legacy `reasoningMode` fields and unknown values)                                             |
| `packages/domain/src/answering/tree.ts`                                             | `allowedChoices`, `resolveEffectiveSelection`, `effortFor`, `parseTierOverrides`, `ENTITLEMENT_UNRESTRICTED`              |
| `packages/domain/src/answering/index.ts`                                            | re-exports                                                                                                                |
| `packages/overlay-core/src/answering-bridge.ts`                                     | `toReasoningMode`, `selectionFromReasoningMode` (transition bridge)                                                       |
| `apps/desktop/src/shared/types/answering.ts`                                        | re-exports + `DEV_TIER_OVERRIDES`                                                                                         |
| `apps/desktop/src/renderer/src/features/answering/use-answering-tree.ts`            | the one hook surfaces read                                                                                                |
| `apps/desktop/src/renderer/src/features/answering/tier-cards.tsx` (+ `.module.css`) | the three cards, shared                                                                                                   |
| `apps/desktop/src/renderer/src/features/answering/effort-fields.tsx`                | the two effort selects, shared                                                                                            |
| `scripts/answering-registry-doc.ts` (+ `.test.ts`)                                  | generator / `--check`                                                                                                     |
| `docs/reference/answering-registry.md`                                              | generated page                                                                                                            |

---

### Task 1: Domain vocabulary and registry

**Files:**

- Create: `packages/domain/src/answering/{tiers,vendors,status,options,registry,index}.ts`
- Test: `packages/domain/src/answering/__tests__/registry.test.ts`
- Modify: `packages/domain/package.json` (`"./answering": "./src/answering/index.ts"` in `exports` and `"./answering": "./dist/answering.mjs"` in `publishConfig.exports`), `packages/domain/tsdown.config.ts` (`answering: "src/answering/index.ts"` entry)

**Interfaces:**

- Produces:

  ```ts
  export const ANSWER_TIERS = { cloud: "CLOUD", local: "LOCAL", byok: "BYOK" } as const;
  export type AnswerTier = ObjectProperties<typeof ANSWER_TIERS>;
  export function isAnswerTier(value: unknown): value is AnswerTier;
  export const ANSWER_VENDORS = { yui: "YUI", gemini: "GEMINI", openai: "OPENAI", anthropic: "ANTHROPIC", llamaCpp: "LLAMA_CPP" } as const;
  export type AnswerVendor = ObjectProperties<typeof ANSWER_VENDORS>;
  export function isAnswerVendor(value: unknown): value is AnswerVendor;
  export const NODE_STATUSES = { available: "available", comingSoon: "coming-soon", disabled: "disabled" } as const;
  export type NodeStatus = ObjectProperties<typeof NODE_STATUSES>;
  export function isSelectable(status: NodeStatus): boolean; // === "available"
  export const EFFORT_LEVELS = { low: "low", medium: "medium", high: "high" } as const;
  export type EffortLevel = ObjectProperties<typeof EFFORT_LEVELS>;
  export const REQUEST_KINDS = { shortAnswer: "shortAnswer", explanation: "explanation", recap: "recap", digest: "digest", keyTest: "keyTest" } as const;
  export type RequestKind = ObjectProperties<typeof REQUEST_KINDS>;
  export const DEFAULT_EFFORT_BY_REQUEST_KIND: Record<RequestKind, EffortLevel>; // low, high, medium, medium, low
  export interface ModelOptionDescriptor { id: "effort"; choices: readonly EffortLevel[] }
  export interface NodeInfo { status: NodeStatus; messageKey?: string; decidedBy: `ADR-${number}` | "dev-override" }
  export interface TierInfo extends NodeInfo { order: number; vendors: readonly AnswerVendor[]; labelKey: string }
  export interface VendorInfo extends NodeInfo { tier: AnswerTier; credential: "none" | "api-key" | "account"; models: readonly string[] | "catalog"; labelKey: string }
  export interface ModelInfo extends NodeInfo { vendor: AnswerVendor; source: "catalog" | "custom"; options: readonly ModelOptionDescriptor[]; creditWeight?: number; labelKey?: string }
  export const ANSWER_TIER_INFO: Record<AnswerTier, TierInfo>;      // as const satisfies
  export const ANSWER_VENDOR_INFO: Record<AnswerVendor, VendorInfo>; // as const satisfies
  export const ANSWER_MODEL_INFO: Record<string, ModelInfo>;         // "gemini-3.8-flash", "gpt-6.1-sol", "claude-sonnet-5-5"
  export const BYOK_MODEL_ID_BY_VENDOR: Record<"GEMINI" | "OPENAI" | "ANTHROPIC", string>;
  ```

  Values: tiers `CLOUD { status: "coming-soon", order: 0, vendors: ["YUI"], labelKey: "answering.tierCloudTitle", messageKey: "answering.cloudComingSoon", decidedBy: "ADR-0069" }`, `LOCAL { "available", 1, ["LLAMA_CPP"], "answering.tierLocalTitle" }`, `BYOK { "available", 2, ["GEMINI","OPENAI","ANTHROPIC"], "answering.tierByokTitle" }`. Vendors: `YUI { tier: "CLOUD", status: "coming-soon", credential: "account", models: [] }`, `LLAMA_CPP { "LOCAL", "available", "none", "catalog" }`, the three BYOK vendors `{ "BYOK", "available", "api-key", [<their id>] }`, labelKeys `answering.vendorGemini` etc. Models: the three ids, `source: "catalog"`, `options: [{ id: "effort", choices: ["low","medium","high"] }]`, no `creditWeight`.

- [ ] **Step 1: Write the failing tests** in `registry.test.ts`:
  - `"every tier lists only vendors the registry knows, and every vendor points back at its tier"`
  - `"tier order is 0,1,2 with CLOUD first and BYOK last"` (`Object.values(ANSWER_TIER_INFO).sort(by order).map(…)` equals `["CLOUD","LOCAL","BYOK"]`)
  - `"CLOUD and YUI are coming-soon with a message; LOCAL, BYOK and their vendors are available"`
  - `"every BYOK vendor has exactly one model, present in ANSWER_MODEL_INFO, with an effort option of low/medium/high"`
  - `"YUI has no models and LLAMA_CPP's models come from the catalog"`
  - `"guards accept registry values and reject strings that only look like them"` (`isAnswerTier("cloud")` is false, `isAnswerTier("CLOUD")` true; same for vendors)
- [ ] **Step 2: Run** `bun run --cwd packages/domain test -- answering` → FAIL (module not found)
- [ ] **Step 3: Implement** the six files with the signatures above. `index.ts` re-exports everything. Add the package export and tsdown entry.
- [ ] **Step 4: Run** `bun run --cwd packages/domain test` → PASS; `bun run --cwd packages/domain build && bun run --cwd packages/domain check-types` → exit 0 and `dist/answering.mjs` exists.
- [ ] **Step 5: Commit** `feat(domain): answering tiers, vendors, models and options as a typed registry`

### Task 2: Preferences and lossless migration

**Files:**

- Create: `packages/domain/src/answering/preferences.ts`, `packages/domain/src/answering/migration.ts`
- Test: `packages/domain/src/answering/__tests__/migration.test.ts`
- Modify: `packages/domain/src/answering/index.ts`

**Interfaces:**

- Consumes: Task 1.
- Produces:

  ```ts
  export interface AnswerSelection { tier: AnswerTier; vendor: AnswerVendor; modelId: string }
  export interface AnswerPreferences extends AnswerSelection {
    version: 1;
    options?: Partial<Record<"shortAnswer" | "explanation", { effort?: EffortLevel }>>;
    recap?: AnswerSelection;
  }
  export const ANSWER_PREFERENCES_VERSION = 1;
  export function isAnswerPreferences(value: unknown): value is AnswerPreferences; // structural; vendor/tier guards; modelId non-empty string; no extra secrets check needed
  export function defaultAnswerPreferences(localModelId: string): AnswerPreferences; // LOCAL / LLAMA_CPP / localModelId, version 1
  export interface LegacyAnswerFields { reasoningMode?: unknown; recapReasoningMode?: unknown; localReasoningModelId?: unknown }
  export interface MigrationInput { answers?: unknown; legacy?: LegacyAnswerFields }
  export interface MigrationDeps { defaultLocalModelId: string; isLocalModelId: (id: string) => boolean }
  export interface MigrationResult { preferences: AnswerPreferences; migratedFrom: string | null } // e.g. "reasoningMode:gemini", "answers.vendor:DEEPSEEK", null
  export function migrateAnswerPreferences(input: MigrationInput, deps: MigrationDeps): MigrationResult;
  ```

  Rules (spec §5, ADR-0069 d.7): a valid `answers` wins; else legacy `reasoningMode` `local-llama` → `LOCAL`/`LLAMA_CPP`/`localReasoningModelId` if `isLocalModelId` else default; `gemini|openai|anthropic` → `BYOK`/that vendor/`BYOK_MODEL_ID_BY_VENDOR`; `recapReasoningMode` → the same mapping into `recap` (omitted when absent or equal to the main selection); anything else → `defaultAnswerPreferences(defaultLocalModelId)`. A vendor or tier the registry does not know, or a vendor not listed under its tier, counts as corrupt. A `modelId` that is not the vendor's model (BYOK) or not `isLocalModelId` (LOCAL) is replaced by the vendor's default, reported in `migratedFrom`.

- [ ] **Step 1: Write the failing tests** (one `it` per row):
  - `"reads a valid answers object unchanged and reports no migration"`
  - `"maps reasoningMode local-llama to LOCAL with the stored localReasoningModelId"`
  - `"maps reasoningMode gemini/openai/anthropic to BYOK with the vendor's default model"` (`it.each`)
  - `"maps recapReasoningMode into recap and omits it when it equals the main selection"`
  - `"falls back to the LOCAL default when nothing is stored"` (`migratedFrom: null`)
  - `"treats an unknown vendor as corrupt and falls back, reporting it"` (`answers.vendor: "DEEPSEEK"` → `migratedFrom: "answers.vendor:DEEPSEEK"`)
  - `"replaces a BYOK modelId that is not the vendor's model, reporting it"`
  - `"replaces a LOCAL modelId the catalog does not know, reporting it"`
  - `"isAnswerPreferences rejects a key-looking field"` (an object with `apiKey` is still structurally valid — document that secrets are kept out by construction, not by this guard; assert the guard ignores unknown fields and the result of `migrateAnswerPreferences` never copies them)
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `preferences.ts` and `migration.ts`; the result object is built field by field (never spread from `input.answers`).
- [ ] **Step 4: Run** `bun run --cwd packages/domain test` → PASS
- [ ] **Step 5: Commit** `feat(domain): AnswerPreferences and the lossless migration from reasoningMode`

### Task 3: Tree derivation, effective selection, effort and dev overrides

**Files:**

- Create: `packages/domain/src/answering/tree.ts`
- Test: `packages/domain/src/answering/__tests__/tree.test.ts`
- Modify: `packages/domain/src/answering/index.ts`

**Interfaces:**

- Consumes: Tasks 1–2.
- Produces:

  ```ts
  export interface Entitlement { cloud: "unrestricted" } // placeholder until ADR-0070's gateway exists
  export const ENTITLEMENT_UNRESTRICTED: Entitlement;
  export type TierStatusOverride = Partial<Record<AnswerTier, NodeStatus>>;
  export function parseTierOverrides(value: string | undefined): TierStatusOverride; // "cloud:available,byok:disabled"; unknown tier/status entries are skipped; never throws
  export interface ModelNode { id: string; status: NodeStatus; messageKey?: string; options: readonly ModelOptionDescriptor[]; source: "catalog" | "custom" }
  export interface VendorNode { id: AnswerVendor; status: NodeStatus; messageKey?: string; credential: VendorInfo["credential"]; labelKey: string; models: readonly ModelNode[] | "catalog" }
  export interface TierNode { id: AnswerTier; status: NodeStatus; messageKey?: string; labelKey: string; order: number; vendors: readonly VendorNode[]; decidedBy: NodeInfo["decidedBy"] }
  export interface AnsweringTree { tiers: readonly TierNode[] /* ordered */; selected: AnswerSelection; effective: AnswerSelection }
  export function allowedChoices(preferences: AnswerPreferences, entitlement: Entitlement, overrides?: TierStatusOverride): AnsweringTree;
  export function resolveEffectiveSelection(preferences: AnswerPreferences, tree: Pick<AnsweringTree, "tiers">, defaultLocalModelId: string): AnswerSelection; // coming-soon/disabled/unknown → LOCAL default; LOCAL keeps its modelId
  export function effortFor(preferences: AnswerPreferences, kind: RequestKind, model: Pick<ModelNode, "options"> | null): EffortLevel | undefined; // undefined when the model has no effort option; else preferences.options?.[kind]?.effort if listed in choices, else DEFAULT_EFFORT_BY_REQUEST_KIND[kind]
  export function isSelectionAllowed(tree: Pick<AnsweringTree, "tiers">, selection: AnswerSelection): boolean; // tier available, vendor available and under that tier, model available (or "catalog")
  ```

  `allowedChoices`: tiers sorted by `order`; a tier's status is `overrides[tier] ?? ANSWER_TIER_INFO[tier].status` and a tier overridden carries `decidedBy: "dev-override"`; vendors with `status: "disabled"` are omitted; a vendor under a non-available tier inherits `coming-soon`/`disabled` for selectability purposes (the node keeps its own status field; `isSelectionAllowed` checks the tier first).

- [ ] **Step 1: Write the failing tests:**
  - `"lists CLOUD, LOCAL, BYOK in that order with the registry statuses"`
  - `"a stored BYOK/GEMINI choice is both selected and effective"`
  - `"a stored CLOUD/YUI choice stays selected but resolves effective to LOCAL with the default model"`
  - `"a disabled vendor is absent from the tree and a selection on it is not allowed"` (use overrides on a vendor via a test-only fixture? overrides are per tier — instead assert with `byok:disabled` that BYOK is absent-from-selectable and `isSelectionAllowed` is false)
  - `"parseTierOverrides accepts cloud:available and skips malformed entries"` (`"cloud:nonsense,,byok"` → `{}`; `"cloud:available,byok:disabled"` → both)
  - `"effortFor returns the request-kind default, honours a listed override, ignores an unlisted one, and is undefined for a model without the option"`
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `tree.ts`.
- [ ] **Step 4: Run** `bun run --cwd packages/domain test` and `check-types` → PASS
- [ ] **Step 5: Commit** `feat(domain): derive the answering tree, the effective selection and effort per request kind`

### Task 4: Bridge to `ReasoningMode`, desktop shared types and the dev override

**Files:**

- Create: `packages/overlay-core/src/answering-bridge.ts`, `packages/overlay-core/src/answering-bridge.test.ts`, `apps/desktop/src/shared/types/answering.ts`
- Modify: `packages/overlay-core/package.json` (dependency `"@invisible-assistant/domain": "workspace:*"`, export `"./answering-bridge"`), `apps/desktop/package.json` (devDependency `"@invisible-assistant/domain": "workspace:*"`), `apps/desktop/src/shared/types/index.ts` (export `* from "./answering"`)

**Interfaces:**

- Consumes: Tasks 1–3; `ReasoningMode`, `DEFAULT_GEMINI_MODEL_ID`, `DEFAULT_OPENAI_MODEL_ID`, `DEFAULT_ANTHROPIC_MODEL_ID` from `reasoning-selection.ts`.
- Produces:
  ```ts
  // overlay-core/src/answering-bridge.ts
  export function toReasoningMode(selection: AnswerSelection): ReasoningMode; // LOCAL→"local-llama"; BYOK GEMINI→"gemini", OPENAI→"openai", ANTHROPIC→"anthropic"; CLOUD/YUI → "local-llama" (never reaches a port: callers resolve the effective selection first)
  export function selectionFromReasoningMode(mode: ReasoningMode, localModelId: string): AnswerSelection;
  // desktop shared/types/answering.ts
  export * from "@invisible-assistant/domain/answering";
  export { toReasoningMode, selectionFromReasoningMode } from "@invisible-assistant/overlay-core/answering-bridge";
  export const DEV_TIER_OVERRIDES: TierStatusOverride; // import.meta.env.DEV === true ? parseTierOverrides(import.meta.env.VITE_YUI_ANSWER_TIERS) : {}
  ```
- [ ] **Step 1: Write the failing tests** in `answering-bridge.test.ts`:
  - `"maps every BYOK vendor to its legacy mode and back without loss"` (`it.each` over the three vendors)
  - `"maps LOCAL to local-llama keeping the model id"`
  - `"the registry's BYOK model ids equal overlay-core's defaults"` (`BYOK_MODEL_ID_BY_VENDOR.GEMINI === DEFAULT_GEMINI_MODEL_ID`, etc. — one source of truth until the rename PR)
- [ ] **Step 2: Run** `bun run --cwd packages/overlay-core test -- answering-bridge` → FAIL
- [ ] **Step 3: Implement** the bridge, add the dependency and export, run `bun install` at the root.
- [ ] **Step 4: Create** `apps/desktop/src/shared/types/answering.ts` and export it from `index.ts`; add the desktop devDependency. `bun run --cwd apps/desktop check-types` → exit 0 (nothing consumes it yet).
- [ ] **Step 5: Run** `bun run --cwd packages/overlay-core test` → PASS
- [ ] **Step 6: Commit** `feat(overlay-core): bridge an AnswerSelection to ReasoningMode; desktop reads the answering registry`

### Task 5: `AppSettings.answers`, main enforces the tree, the old gate goes

**Files:**

- Modify: `apps/desktop/src/shared/types/settings.ts` (`answers: AnswerPreferences` replaces `reasoningMode`, `localReasoningModelId`, `recapReasoningMode`), `apps/desktop/src/shared/types/session.ts` (`SessionSettings.answers: AnswerPreferences`; keep `reasoningMode?`/`localReasoningModelId?` as optional legacy fields read only by the migration; `isSessionSettings` accepts either shape), `apps/desktop/src/shared/types/settings-validation.ts` (`answers` validator: `isAnswerPreferences` and `isSelectionAllowed(allowedChoices(value, ENTITLEMENT_UNRESTRICTED, DEV_TIER_OVERRIDES), value)` and, for LOCAL, `llmCatalogEntry(modelId) !== null`), `apps/desktop/src/shared/types/ai.ts` (delete `CLOUD_ANSWERS_AVAILABLE`, `LOCAL_REASONING_MODE`, `isAvailableReasoningMode`, `migrateReasoningMode`), `apps/desktop/src/shared/types/index.ts`, `apps/desktop/src/main/infrastructure/settings-store.ts` (`answers: migrateAnswerPreferences({ answers: value.answers, legacy: value }, { defaultLocalModelId: DEFAULT_LLM_MODEL_ID, isLocalModelId: (id) => llmCatalogEntry(id) !== null }).preferences`; log `migratedFrom` when non-null), `apps/desktop/src/main/ipc/session.ipc.ts` (refuse a `SessionSettings.answers` that `isSelectionAllowed` rejects, message `session:start refused: <tier> is not available — <reason>`), `apps/desktop/src/main/ai/reasoning-provider.ts` (replace the `isAvailableReasoningMode` refusal with the tree: resolve `effective = resolveEffectiveSelection(prefs, tree, DEFAULT_LLM_MODEL_ID)`, then `globalReasoningMode: toReasoningMode(effective)`, `localReasoningModelId: effective.tier === "LOCAL" ? effective.modelId : DEFAULT_LLM_MODEL_ID`), `apps/desktop/src/main/session/session-manager.ts` and `apps/desktop/src/main/index.ts` (read `settings.answers` / `session.settings.answers`, recap uses `answers.recap ?? answers`), `apps/desktop/src/renderer/src/app/settings-store.ts` (`setAnswers(answers: AnswerPreferences)` replaces the three setters; `SetupDefaults` carries `answers`), `apps/desktop/src/renderer/src/test/fake-api.ts`, `render.tsx`, `features/thread/test-thread-render.tsx` (fixtures carry `answers`), `apps/desktop/src/renderer/src/features/models/answer-model.ts` (`resolveAnswerModel({ answers, profile })`), `use-session-draft.ts`, `use-session-answer-model.ts`, and every renderer file that still names `reasoningMode`/`localReasoningModelId`/`recapReasoningMode` — **mechanically**, keeping today's behaviour (Task 6 redesigns the surfaces).
- Delete: `apps/desktop/src/shared/types/cloud-answers-switch.test.ts`, `apps/desktop/src/renderer/src/test/cloud-answers.ts`; remove every `shipCloudAnswers()` / `withCloudAnswersSwitch` / `vi.mock("@shared/types", …cloud-answers…)` from tests; `grep -rn VITE_YUI_CLOUD_ANSWERS` must return nothing (`.env.example`, docs included).
- Test: `apps/desktop/src/main/infrastructure/settings-store.test.ts`, `apps/desktop/src/shared/types/settings-validation.test.ts`, `apps/desktop/src/main/ai/reasoning-provider.test.ts`, `apps/desktop/src/main/session/session-manager.test.ts`, `apps/desktop/src/main/ipc/session.ipc.test.ts` (whichever exist; create the missing one next to its module)

**Interfaces:**

- Consumes: Tasks 1–4.
- Produces: `AppSettings.answers`, `SessionSettings.answers`, `useSettings().setAnswers`, `resolveAnswerModel({ answers, profile })`, `SetupDefaults = Pick<AppSettings, "audioMode" | "transcriptionMode" | "answers" | "microphoneDeviceId">`.

- [ ] **Step 1: Write the failing tests:**
  - settings-store: `"reads a pre-registry settings.json (reasoningMode gemini, recapReasoningMode local-llama, localReasoningModelId X) as BYOK/GEMINI with recap LOCAL/X, and writes answers on the next save"`; `"reads a settings.json with no answers and no reasoningMode as the LOCAL default"`; `"keeps a stored CLOUD/YUI choice (does not rewrite it to LOCAL)"`.
  - settings-validation: `"accepts answers on BYOK/GEMINI/gemini-3.8-flash"`; `"refuses answers on CLOUD/YUI with the coming-soon reason"`; `"refuses a LOCAL modelId the catalog does not know"`; `"drops reasoningMode from a patch (no longer a field)"`.
  - reasoning-provider: `"BYOK/ANTHROPIC resolves to the Anthropic port with claude-sonnet-5-5"`; `"a confidential profile with BYOK preferences builds the local port and never a vendor port"`; `"a stored CLOUD/YUI choice resolves to the local port with the default model"`.
  - session-manager: `"a session recorded with legacy reasoningMode gemini digests on BYOK/GEMINI after the upgrade"`; `"recap uses answers.recap when present, else answers"`.
  - session.ipc: `"session:start refuses answers on CLOUD/YUI"`, `"accepts BYOK/OPENAI"`.
- [ ] **Step 2: Run** `bun run --cwd apps/desktop test -- settings-store settings-validation reasoning-provider session-manager session.ipc` → FAIL (type errors count as failure)
- [ ] **Step 3: Implement** the shared type change, main, the renderer plumbing, the fixtures, and delete the old gate. Until Task 6, the Settings and onboarding components may use `toReasoningMode(settings.answers)` and `selectionFromReasoningMode(mode, modelId)` to keep their current logic compiling and behaving as before — except that BYOK is now selectable (write `answers` with `tier: "BYOK"`); do not add any `comingSoon` gating back.
- [ ] **Step 4: Run** `bun run --cwd apps/desktop check-types` → exit 0; `bun run --cwd apps/desktop test` → PASS (a renderer test that asserted "Coming soon" on Own key / key rows is rewritten to assert the full form; a test that only exercised the gate is deleted)
- [ ] **Step 5: Commit** in two commits: `feat(desktop): AppSettings.answers replaces reasoningMode; main enforces the answering tree` and `refactor(desktop): remove the cloud-answers gate and its dev switch`

### Task 6a: Shared tier cards and effort fields; Settings › Answers draws the tree

**Files:**

- Create: `apps/desktop/src/renderer/src/features/answering/use-answering-tree.ts`, `tier-cards.tsx`, `tier-cards.module.css`, `effort-fields.tsx`, `tier-cards.test.tsx`, `effort-fields.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/settings/answers-section.tsx` (and its `.module.css`), `apps/desktop/src/renderer/src/features/settings/settings-page.tsx` (nav "Key" hint reads `answers.tier === "BYOK"` and the vendor's key), `apps/desktop/src/renderer/src/features/settings/api-key-row.tsx` (remove the `comingSoon` prop and branch), `packages/i18n/messages/en.json` + `es.json`
- Test: `apps/desktop/src/renderer/src/features/settings/settings-page.test.tsx`

**Interfaces:**

- Consumes: Task 5.
- Produces:

  ```ts
  export function useAnsweringTree(): AnsweringTree; // allowedChoices(settings.answers, ENTITLEMENT_UNRESTRICTED, DEV_TIER_OVERRIDES)
  export function TierCards(props: { tree: AnsweringTree; value: AnswerTier; onChange: (tier: AnswerTier) => void; statusLine: (tier: TierNode) => ReactNode; variant: "settings" | "onboarding" }): JSX.Element;
  // role="radiogroup" aria-label=t("answering.whereLabel"); one role="radio" per tier in tree order; disabled + data-status when not selectable; the tier's messageKey rendered under the cards when the selected-or-any tier is coming-soon
  export function EffortFields(props: { model: ModelNode | null; value: AnswerPreferences["options"]; onChange?: (options: AnswerPreferences["options"]) => void }): JSX.Element;
  // intro copy t("answering.effortIntro"); two <Select> with aria-labels t("answering.effortShortAnswers") / t("answering.effortExplanations"); each lists model.options effort choices; disabled with t("common.comingSoon") while onChange is undefined; "answering.effortNotAdjustable" when model has no effort option
  ```

  i18n keys to add (en/es): `answering.whereLabel` "Where answers run", `answering.tierCloudTitle` "Cloud", `answering.tierCloudBody` "Easiest and best quality. One sign-in, no keys to manage.", `answering.tierLocalTitle` "This Mac", `answering.tierLocalBody` "Private. Runs on this Mac.", `answering.tierByokTitle` "Own key", `answering.tierByokBody` "Your provider, your bill.", `answering.cloudComingSoon` "Yui Cloud is coming soon. Until then, answers run on this Mac or with your own key.", `answering.vendorGemini` "Gemini", `answering.vendorOpenai` "OpenAI", `answering.vendorAnthropic` "Anthropic", `answering.vendorLabel` "Provider", `answering.modelLabel` "Model", `answering.effortIntro` "Short answers run at low effort; explanations go up to high. You can change this later.", `answering.effortShortAnswers` "Short answers", `answering.effortExplanations` "Explanations", `answering.effortNotAdjustable` "Not adjustable for this model", `answering.effortLow` "Low", `answering.effortMedium` "Medium", `answering.effortHigh` "High". Remove `settings.reasoningCloudComingSoon`, `settings.apiKeyComingSoonHint`, `settings.answersEngineLabel`, `settings.engineLocalTitle/Description`, `settings.engineKeyTitle/Description` once unused.

- [ ] **Step 1: Write the failing tests:**
  - tier-cards: `"draws CLOUD, LOCAL, BYOK in that order; CLOUD disabled with 'Coming soon' and its message; LOCAL and BYOK enabled"`; `"clicking BYOK calls onChange('BYOK'); clicking CLOUD calls nothing"`.
  - effort-fields: `"shows Short answers=low and Explanations=high as the only, disabled choices for gemini-3.8-flash"`; `"says not adjustable for a model without an effort option"`.
  - settings-page: `"Answers shows three cards; choosing Own key stores tier BYOK with the first vendor's model"`; `"the Provider select switches vendor and the key row shows the full form (field, Save; Test and Remove once saved)"`; `"the Model select lists the vendor's one model, disabled"`; `"the effort fields are shown under the cards"`; `"marks Answers with Key while BYOK is chosen and the vendor has no key"`; `"Recap engine lists This Mac and the three BYOK vendors, Cloud disabled"`; keep the existing confidential-note test.
- [ ] **Step 2: Run** `bun run --cwd apps/desktop test -- answering settings-page` → FAIL
- [ ] **Step 3: Implement** the hook, the two components (styles adapted from `answers-section.module.css`'s engine cards so Settings keeps its look; the onboarding variant reuses the same CSS module with a `data-variant` attribute), rewrite `answers-section.tsx` on top of them, remove `comingSoon` from `ApiKeyRow`, add the i18n keys to both files.
- [ ] **Step 4: Run** `bun run --cwd apps/desktop test -- answering settings` and `check-types` → PASS; `bun run --cwd packages/i18n test` → PASS (both message files have the same keys)
- [ ] **Step 5: Commit** `feat(desktop): Settings › Answers draws Cloud, This Mac and Own key from the answering tree`

### Task 6b: Onboarding Answers step and Home read the same tree

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/onboarding/answers-step.tsx` (cards → `TierCards`, provider select → vendor nodes, model select + `EffortFields` under the cards; `AnswersWhere` becomes `AnswerTier`; delete `CLOUD_PROVIDERS` in favour of the tree + `BYOK_MODEL_ID_BY_VENDOR`), `apps/desktop/src/renderer/src/features/onboarding/setup-wizard.tsx` (draft carries `answers: AnswerPreferences`; first run and replay start on the saved tier, default `LOCAL`; no card is "recommended"; `chooseWhere(tier)` writes `answers` with the vendor/model for that tier; `keepAsIs` restores `settings.answers`), `apps/desktop/src/renderer/src/features/onboarding/readiness-stage.tsx` + `practice-call.tsx` (read `answers`), `apps/desktop/src/renderer/src/features/home/home-page.tsx` (footer from `resolveAnswerModel({ answers, profile })`; the "no key" warning keyed by `answers.vendor`; the "Cloud answers are coming soon" line replaced by nothing — the footer already names where answers run)
- Test: `apps/desktop/src/renderer/src/features/onboarding/setup-wizard.test.tsx`, `apps/desktop/src/renderer/src/features/home/home-page.test.tsx`
- Remove i18n keys once unused: `onboarding.answersCloudComingSoon`, `onboarding.answersCloudTag`, `onboarding.answersCloudSimulatedNote`, `onboarding.answersCloudSignedIn` (keep any key another screen still uses — grep first).

- [ ] **Step 1: Write the failing tests:**
  - setup-wizard: `"a first run opens Answers on This Mac with Cloud disabled and Own key enabled"`; `"choosing Own key, Anthropic and saving writes answers BYOK/ANTHROPIC/claude-sonnet-5-5"`; `"a replay starts on the saved tier (BYOK) and Keep as is restores it"`; `"the effort fields appear under the cards with low/high"`.
  - home-page: `"the footer names Answers in cloud · Anthropic · claude-sonnet-5-5 for BYOK/ANTHROPIC"`; `"warns 'No Anthropic key on this Mac yet' before Start when BYOK/ANTHROPIC has no key"`; `"a confidential profile forces the footer to this Mac"`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run --cwd apps/desktop test` and `check-types` → PASS
- [ ] **Step 5: Commit** `feat(desktop): onboarding and Home read the answering tree; BYOK selectable on a first run`

### Task 7: Effort per request kind from the registry (Explain goes to `high`)

**Files:**

- Modify: `apps/desktop/src/main/ai/reasoning-provider.ts` (the resolver result gains `effortFor: (kind: RequestKind) => EffortLevel | undefined`, computed from `settings.answers` and `ANSWER_MODEL_INFO[effective.modelId] ?? null`), `apps/desktop/src/main/ai/ask-session.ts` (`reasoningEffort: result.effortFor("shortAnswer")` at the live Ask, `result.effortFor("explanation")` at Explain), the recap and digest request builders (`"recap"`, `"digest"`), `apps/desktop/src/main/ai/verify-*-key.ts` only if they build a `ProviderRequest` with effort (`"keyTest"`)
- Test: `apps/desktop/src/main/ai/ask-session.test.ts`, `apps/desktop/src/main/ai/reasoning-provider.test.ts`

- [ ] **Step 1: Write the failing tests:** `"a live Ask on BYOK/GEMINI sends reasoningEffort low and Explain sends high"`; `"a local model sends no reasoningEffort"`; `"a stored options.explanation.effort of medium is honoured when the model lists it"`.
- [ ] **Step 2: Run** → FAIL (Explain still sends `medium`)
- [ ] **Step 3: Implement.** Update ADR-0040's Status line in Task 9, not here.
- [ ] **Step 4: Run** `bun run --cwd apps/desktop test -- ask-session reasoning-provider` → PASS
- [ ] **Step 5: Commit** `feat(desktop): effort per request kind comes from the answering registry; Explain runs at high`

### Task 8: Generated registry page checked in `verify`

**Files:**

- Create: `scripts/answering-registry-doc.ts`, `scripts/answering-registry-doc.test.ts`, `docs/reference/answering-registry.md`
- Modify: root `package.json` (`"docs:answering": "bun scripts/answering-registry-doc.ts"`; append `&& bun run docs:answering --check` to `verify`)

**Interfaces:**

- Produces:

  ```ts
  export function renderAnsweringRegistry(): string; // the Markdown between the markers, deterministic, trailing newline
  export function applyGenerated(existing: string, generated: string): string; // replaces the block between <!-- generated:answering-registry --> and <!-- /generated -->; throws if markers are missing
  // CLI: no flag → writes the file; --check → exit 1 with a unified diff on stdout when the committed file differs
  ```

  Tables: Tiers (id, order, status, decided by, vendors), Vendors (id, tier, status, credential, models), Models (id, vendor, status, effort choices, credit weight), Effort by request kind. Import the registry by relative path (`../packages/domain/src/answering/index.ts`). The hand-written prose outside the markers: one paragraph linking ADR-0069 and ADR-0072 and saying the block is generated by `bun run docs:answering`.

- [ ] **Step 1: Write the failing tests** (bun test): `"renders every tier, vendor and model from the registry"`; `"applyGenerated replaces only the block between the markers"`; `"--check exits 1 and prints a diff when the file is stale"` (spawn `bun scripts/answering-registry-doc.ts --check` against a temp copy with a stale block).
- [ ] **Step 2: Run** `bun test ./scripts/answering-registry-doc.test.ts` → FAIL
- [ ] **Step 3: Implement**, generate the page, wire `package.json`.
- [ ] **Step 4: Run** `bun run docs:answering --check` → exit 0; `bun test ./scripts/` → PASS
- [ ] **Step 5: Commit** `feat(docs): generate docs/reference/answering-registry.md from the registry and check it in verify`

### Task 9: Docs track the code; ADR statuses; plan deleted

**Files:**

- Modify: `apps/documentation/src/content/docs/desktop/flow/onboarding.mdx` (Answers stage: three cards, Local preselected, BYOK vendor/model/effort fields, copy as shipped), `desktop/flow/settings.mdx` (Answers section rewritten for the tree; the "Planned, not built: cloud answers" note now describes only Cloud), `desktop/flow/home.mdx` (footer line), `desktop/settings-and-memory.mdx` (what `settings.json` stores: `answers`), `docs/adr/0069…`, `0070…`, `0071…`, `0072…` Status lines (0069, 0071, 0072 → `accepted; implemented on feat/answering-registry (PR #…); not verified in the running app`; 0070 stays `proposed` with a note that `creditWeight` exists and is empty), `docs/adr/0068…` (dated Amendment: superseded in part, implemented), `docs/adr/0030…` and `0031…` (Status: suspension lifted, selectable under BYOK), `docs/adr/0040…` (Status: decision 1 implemented by Task 7), `docs/specs/2026-10-21-…md` (status banner: shipped, what is not), `CLAUDE.md` (desktop import rule: `@invisible-assistant/domain/answering` only), `apps/documentation/src/content/docs/features/answering.mdx` (new, via the `feature-docs` skill: ≤100 lines, "Where it lives" table, `lastVerified: 2026-10-21`)
- Delete: `docs/plans/2026-10-21-answering-registry.md`

- [ ] **Step 1:** Rewrite the pages from the code as it is on the branch (open each component and copy the real strings), never from the spec.
- [ ] **Step 2:** `bun run adr:list | grep -E '^00(30|31|40|68|69|70|71|72) '` shows the new Status lines; `bunx oxfmt --check docs apps/documentation CLAUDE.md` → exit 0.
- [ ] **Step 3: Commit** `docs: answering tiers, vendors and models as shipped; ADR statuses; feature doc`

### Task 10: Whole-branch verification and PR

- [ ] `bun run verify > /tmp/verify.log 2>&1; echo "exit: $?"` → 0, counts noted.
- [ ] `grep -rn "CLOUD_ANSWERS_AVAILABLE\|isAvailableReasoningMode\|migrateReasoningMode\|VITE_YUI_CLOUD_ANSWERS\|shipCloudAnswers" apps packages scripts docs` → nothing.
- [ ] PR `feat(desktop): answering tiers, vendors and models; BYOK available, Cloud coming soon` with base `feat/desktop-settings-redesign`, written with `cs-write-handoff`, "not verified live" stated.

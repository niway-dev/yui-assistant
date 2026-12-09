# 01 — Add speaker voice domain types, event-log validation, pure resolution, and ADR 0092

| Field                  | Value                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `01`                                                                                                                        |
| **Priority**           | `P0`                                                                                                                        |
| **Wave**               | `Wave 1`                                                                                                                    |
| **Risk**               | 🟡 Medium                                                                                                                   |
| **Depends on**         | `None`                                                                                                                      |
| **Blocks**             | `03`, `04`, `05`                                                                                                            |
| **Surface / Evidence** | `None (non-UI)`                                                                                                             |
| **Workers**            | `Sonnet medium` (contracts/resolution/tests) + `Haiku high` (exports/ADR) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/speaker-domain-and-resolution`                                                                                        |

## Problem & evidence

Yui only models physical capture channels (`"me" | "them"`), with no voice-cluster identifier on speech events and no pure resolution layer for per-call speaker names, cluster merges, or per-segment overrides.

**Verified on HEAD (`55a1db7b`):**

- `packages/overlay-core/src/session-context.ts:18` (`Speaker`): `export type Speaker = "them" | "me";` and `SpeechEvent` (`packages/overlay-core/src/session-context.ts:31-57`) carries no voice-cluster field.
- `packages/overlay-core/src/event-log.ts:71-78` (`isValidSessionEvent`): validates `speaker`, `text`, `echo`, and `durationMs` for `"speech"`, with no check for `voiceId`.
- `packages/overlay-core/package.json:13-105` and `packages/overlay-core/tsdown.config.ts:4-42`: export 44 subpaths; no `./speakers` subpath exists.

**Concrete failure:** Downstream surfaces have no shared `VoiceId` type, no validated storage contract, and no deterministic naming/merge resolver.

## Objective & scope

**Goal:** Establish the pure speaker domain in `@invisible-assistant/overlay-core` (`VoiceId`, `SpeechEvent.voiceId?`, `SessionSpeakers`, deterministic resolution/merge/numbering helpers), validate `voiceId` in `event-log.ts`, export `./speakers`, and commit ADR 0092.

**In scope:**

- Add `VoiceId`, `isVoiceId`, and optional `voiceId?: VoiceId` to `SpeechEvent` in `session-context.ts`.
- Validate optional `voiceId` (and matching channel prefix) in `isValidSessionEvent` (`event-log.ts`).
- Create `packages/overlay-core/src/speakers.ts` + `speakers.test.ts` with `SessionSpeakers`, resolution, merges, deterministic `colorIndex` and `speakerNumber`, and display/prompt label formatters.
- Export `./speakers` in `packages/overlay-core/package.json` (`exports` + `publishConfig.exports`) and `packages/overlay-core/tsdown.config.ts`.
- Create `docs/adr/0092-local-speaker-diarization-and-per-call-labels.md` matching `0091`'s section layout.

**Out of scope:**

- Updating projections (`thread-view.ts`, `bounded-transcript.ts`, `transcript-md.ts`, `call-recap.ts`, `digest.ts`) — owned by Issue `03`.
- Electron IPC, `speakers.json` persistence, and desktop UI — owned by Issues `04`, `06`, `07`.
- Live/offline ML diarization algorithms — owned by Issues `05`, `09`, `10`.

## Solution design

### Files to touch

| Action | Path                                                             | Responsibility                                                                                                             |
| ------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Modify | `packages/overlay-core/src/session-context.ts`                   | Add `VoiceId`, `isVoiceId`, and `SpeechEvent.voiceId?: VoiceId`                                                            |
| Modify | `packages/overlay-core/src/event-log.ts`                         | Enforce `record.voiceId === undefined \|\| (isVoiceId(record.voiceId) && record.voiceId.startsWith(record.speaker + ":"))` |
| Modify | `packages/overlay-core/src/event-log.test.ts`                    | Add valid, malformed, and cross-channel `voiceId` tests                                                                    |
| Create | `packages/overlay-core/src/speakers.ts`                          | `SessionSpeakers`, `SpeakerLabelEntry`, `DiarizationStatus`, resolution, merge, display & prompt formatters                |
| Create | `packages/overlay-core/src/speakers.test.ts`                     | Unit tests for all precedence, cycle, numbering, colorIndex, echo, and malformed-input cases                               |
| Modify | `packages/overlay-core/package.json`                             | Add `"./speakers"` to `exports` and `publishConfig.exports`                                                                |
| Modify | `packages/overlay-core/tsdown.config.ts`                         | Add `"src/speakers.ts"` to `entry`                                                                                         |
| Create | `docs/adr/0092-local-speaker-diarization-and-per-call-labels.md` | Record ADR 0092 (Status, Context, Decision, Alternatives rejected, Consequences, Non-goals, Reopen when)                   |

### Contracts, interfaces and options

```ts
// packages/overlay-core/src/session-context.ts
export type VoiceId = `${Speaker}:${number}`; // validated by /^(me|them):[1-9]\d*$/
export function isVoiceId(value: unknown): value is VoiceId;

// packages/overlay-core/src/speakers.ts
export type DiarizationStatus = "not-started" | "running" | "complete" | "failed" | "skipped";
export interface SpeakerLabelEntry {
  name: string;
  colorIndex?: number;
}
export interface SessionSpeakers {
  version: 1;
  refined: Record<string, VoiceId>;
  overrides: Record<string, VoiceId>;
  merges: Record<VoiceId, VoiceId>;
  labels: Record<VoiceId, SpeakerLabelEntry>;
  refinement: {
    status: DiarizationStatus;
    coversParts: number[];
    attempts: number;
    lastError?: string;
    completedAt?: number;
    numSpeakersHint?: { me?: number | null; them?: number | null };
  };
}
export function emptySessionSpeakers(): SessionSpeakers;
// returns { version: 1, refined: {}, overrides: {}, merges: {}, labels: {}, refinement: { status: "not-started", coversParts: [], attempts: 0 } } (optional fields omitted)
export function speechSpeakerKey(event: Pick<SpeechEvent, "t" | "speaker">): string; // `${event.t}:${event.speaker}`
export function voiceChannel(voiceId: VoiceId): Speaker; // "me" | "them" (throws Error if !isVoiceId)
export function voiceNumber(voiceId: VoiceId): number; // positive safe integer suffix >= 1 (throws Error if !isVoiceId; isVoiceId rejects unsafe integers > Number.MAX_SAFE_INTEGER)
export function canonicalVoiceId(
  voiceId: VoiceId,
  merges: Readonly<Record<string, VoiceId>>,
): VoiceId;
export function resolveSegmentVoiceId(
  event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">,
  speakers?: SessionSpeakers | null,
): VoiceId; // validates event.voiceId at runtime with isVoiceId + channel prefix match before applying merges
export interface ResolvedVoice {
  voiceId: VoiceId;
  channel: Speaker;
  customName: string | null;
  /** 1-based unique number for unnamed voices on a multi-voice channel; null if named OR channel has <= 1 distinct voice. */
  speakerNumber: number | null;
  /** Deterministic 0-based palette slot: labels[canonicalVoiceId].colorIndex (non-negative int) ?? (voiceNumber(canonicalVoiceId) - 1). */
  colorIndex: number;
}
export interface ResolvedSessionSpeakers {
  voicesByChannel: { me: VoiceId[]; them: VoiceId[] };
  byVoiceId: ReadonlyMap<VoiceId, ResolvedVoice>;
  voiceOf(event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">): ResolvedVoice;
}
export function resolveSessionSpeakers(
  events: readonly SessionEvent[],
  speakers?: SessionSpeakers | null,
): ResolvedSessionSpeakers;
export function formatSpeakerPromptLabel(voice: ResolvedVoice): string;
// customName -> `${channel} (${customName})`; speakerNumber !== null -> `${channel} (Speaker ${speakerNumber})`; else channel ("me" | "them")
export function formatSpeakerTextLabel(
  voice: ResolvedVoice,
  copy?: { me: string; them: string; numbered: (n: number) => string },
): string;
// Defaults copy to { me: "Me", them: "Them", numbered: (n) => `Speaker ${n}` }. customName -> customName; speakerNumber !== null -> copy.numbered(speakerNumber); else channel === "me" ? copy.me : copy.them
```

Exact discovery & numbering rules in `resolveSessionSpeakers(events, speakers)`:

1. Sort non-echo `SpeechEvent`s by `a.t - b.t || a.speaker.localeCompare(b.speaker)`; collect distinct canonical `voiceId`s (after applying `merges`) in order of first appearance (ignore `labels`/`overrides` keys never referenced by a non-echo speech event).
2. `customName` & `colorIndex`: always read from `speakers?.labels[canonicalVoiceId]` (post-merge target); trimmed empty/whitespace `name` resolves to `null`.
3. `speakerNumber`: only channels with `voicesByChannel[ch].length > 1` assign numbers. Walk all discovered voices in first-appearance order: if a voice belongs to a multi-voice channel (`voicesByChannel[ch].length > 1`), allocate the next call-wide integer `seq++` (starting at `1`), and set `speakerNumber = customName === null ? seq : null` (so renaming `them:1` to `"Ana"` keeps `them:2` stable at `Speaker 2`, never renumbering `them:2` to `Speaker 1`!).
4. `colorIndex`: valid non-negative integer `speakers?.labels[voiceId]?.colorIndex`, otherwise `voiceNumber(voiceId) - 1`.
5. `voiceOf(event)` for an unseen voice (e.g. `echo: true` event resolving to a voice not in `byVoiceId`): synthesizes `{ voiceId, channel: event.speaker, customName: trimmedLabelOrNull, speakerNumber: null, colorIndex: validColor ?? voiceNumber(voiceId) - 1 }`.

### Edge cases

| Case                                                                                    | Expected behavior                                                                                                            |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Older `events.jsonl` line with no `voiceId` and `speakers = null`                       | Resolves to `"me:1"` or `"them:1"`, `speakerNumber: null`, `colorIndex: 0`; renders `Me`/`Them` and prompt `me`/`them`       |
| `voiceId` `"them:0"`, `"other:1"`, `123`, or `"me:1"` on `speaker: "them"`              | `isVoiceId` rejects invalid syntax; `isValidSessionEvent` rejects invalid or cross-channel `voiceId`                         |
| Malformed non-`VoiceId` string or cross-channel value in `overrides`/`refined`/`merges` | Ignored at runtime (falls through to next precedence tier; `canonicalVoiceId` stops before any invalid or cross-channel hop) |
| Cyclic `merges` (`{ "them:1": "them:2", "them:2": "them:1" }`)                          | `canonicalVoiceId` tracks visited set and stops before revisiting, returning the last unvisited target                       |
| 1 local (`me:1` unnamed) + 5 remote (`them:1..5`)                                       | `me:1` gets `speakerNumber: null` (`Me`); `them:1..5` get `1..5`; renaming `them:1` -> `"Ana"` keeps `them:2` at `Speaker 2` |
| 2 local (`me:1`, `me:2`) + 2 remote (`them:1`, `them:2`), all unnamed                   | Allocated `1, 2, 3, 4` by first appearance across the call                                                                   |
| `labels[voiceId].name` is `""` or `"   "`                                               | Treated as `customName: null`                                                                                                |
| Echo-flagged `SpeechEvent` (`echo: true`)                                               | Excluded from `voicesByChannel` discovery; `voiceOf(event)` returns synthesized `ResolvedVoice` with `speakerNumber: null`   |

### Existing code to reuse

- `packages/overlay-core/src/session-context.ts:18-57` (`Speaker`, `SpeechEvent`): extend in place.
- `packages/overlay-core/src/event-log.ts:63-79` (`isValidSessionEvent`): add `voiceId` guard beside `echo` and `durationMs`.
- `packages/overlay-core/src/event-log.test.ts:1-60`: mirror JSONL validation tests.
- `docs/adr/0091-overlay-windows-never-activate-the-app.md:1-59`: match exact ADR Markdown structure (`# ADR 0092 — ...`, `- **Status:** ...`, Context, Decision, Alternatives rejected, Consequences, Non-goals, Reopen when).

## Decisions

| Decision                                                                                  | Chosen                                                                                                          | Rejected                                                       | Owner         | Status       |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------- | ------------ |
| Keep `SpeechEvent.speaker` as `"me" \| "them"` and add `voiceId?: VoiceId`                | Preserves `speechSegmentKey`, `review.json`, recap citations, echo filter, and Replay tracks                    | Replacing `speaker` breaks all existing keys and stored calls  | user          | settled      |
| Channel-scoped `VoiceId` (`"me:1"`, `"them:2"`)                                           | Prevents collisions between local and remote speakers; enforces channel invariant                               | Unscoped `"S1"` / `"S2"` allows cross-channel ambiguity        | agent-default | settled      |
| Call-wide stable sequential numbering for multi-voice channels (reserved even when named) | Prevents two different people both showing as `Speaker 1` and prevents renaming `them:1` from shifting `them:2` | Re-numbering remaining unnamed speakers shifts labels mid-call | agent-default | review-in-PR |

## Execution units

### U1 — Add `VoiceId` to `session-context.ts` and validate in `event-log.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `packages/overlay-core/src/session-context.ts:17-65`, `packages/overlay-core/src/event-log.ts:62-82`, `packages/overlay-core/src/event-log.test.ts:1-60`
- **TDD first:** In `event-log.test.ts`, add tests asserting `isValidSessionEvent` accepts `voiceId: "them:2"` on `speaker: "them"` and rejects `"them:0"`, `"bad"`, and cross-channel `"me:1"` on `speaker: "them"`. Confirm reject tests fail before editing.
- **Edit:** Export `VoiceId` and `isVoiceId` in `session-context.ts`, add `voiceId?: VoiceId` to `SpeechEvent`, and enforce valid + channel-matching `voiceId` in `event-log.ts`.
- **Check:** `bun --cwd packages/overlay-core run test` → exit `0`.
- **Stop & escalate if:** `SpeechEvent` or `isValidSessionEvent` already defines a speaker sub-ID field with a different format.

### U2 — Implement `speakers.ts` resolution, merges, and formatters (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `packages/overlay-core/src/session-context.ts:17-65`, `packages/overlay-core/package.json:13-113`
- **TDD first:** Create `packages/overlay-core/src/speakers.test.ts` covering all 8 rows in `### Edge cases` plus `colorIndex` derivation and `voiceOf` unseen fallback. Confirm failure (missing module).
- **Edit:** Create `packages/overlay-core/src/speakers.ts` implementing the exact contract above with zero Node/Electron imports.
- **Check:** `bun --cwd packages/overlay-core run test` → exit `0`.
- **Stop & escalate if:** `packages/overlay-core` has an incompatible TypeScript compiler option preventing template literal `VoiceId`.

### U3 — Wire `./speakers` exports and add ADR 0092 (`Haiku high` / `Hydrogen low`)

- **Read:** `packages/overlay-core/package.json:13-105`, `packages/overlay-core/tsdown.config.ts:1-62`, `docs/adr/0091-overlay-windows-never-activate-the-app.md:1-59`
- **TDD first:** Run `bun test ./scripts/adr-list.test.ts` as baseline.
- **Edit:** Add `"./speakers"` to `packages/overlay-core/package.json` (`exports` -> `"./src/speakers.ts"`, `publishConfig.exports` -> `"./dist/speakers.mjs"`), add `"src/speakers.ts"` to `packages/overlay-core/tsdown.config.ts` (leave existing unrelated exports untouched), and create `docs/adr/0092-local-speaker-diarization-and-per-call-labels.md` matching `0091`'s sections (`Status: accepted (2026-12-09); Wave 1 domain implemented`, `Date: 2026-12-09`, `Relates to: docs/execution-plan.md (D6/N5), ADR 0024, ADR 0025, ADR 0073, ADR 0081, ADR 0082, ADR 0091`, Context/Decision covering the 5 Shared invariants + Stage A/B hybrid architecture from `00-overview.md`, Alternatives rejected: offline-only / cloud diarization / cross-call voiceprints / mutating `events.jsonl`, Consequences, Non-goals, Reopen when).
- **Check:** `bun --cwd packages/overlay-core run build && bun --cwd packages/overlay-core run check-types && bun run adr:list diarization && bun test ./scripts/adr-list.test.ts` → exit `0`.
- **Stop & escalate if:** `docs/adr/0092-*.md` already exists on `HEAD`.

### U4 — Independent verification (`Sonnet medium` / `Hydrogen medium`)

- **Read:** Full branch diff against `AC1..AC5` and `### Edge cases`.
- **Edit:** Fix any finding within `### Files to touch` and re-run `## Verification`.
- **Check:** All commands in `## Verification` exit `0`.
- **Stop & escalate if:** Any fix requires editing files outside `### Files to touch`.

## Acceptance criteria

- [ ] **AC1** `isVoiceId` accepts `"me:1"`, `"them:12"` and rejects `"them:0"`, `"me:-1"`, `"S1"`, and non-strings; `isValidSessionEvent` rejects invalid or cross-channel `voiceId`.
- [ ] **AC2** `resolveSegmentVoiceId` honors `overrides > refined > event.voiceId > "${speaker}:1"`, ignores malformed/cross-channel entries, and terminates on cyclic `merges`.
- [ ] **AC3** `resolveSessionSpeakers` keeps single-speaker unnamed channels at `speakerNumber: null`, allocates stable call-wide numbers on multi-voice channels, computes `colorIndex` deterministically, and excludes `echo: true` from discovery while supporting `voiceOf(echoEvent)`.
- [ ] **AC4** `@invisible-assistant/overlay-core/speakers` builds cleanly via `tsdown` and passes `tsc --noEmit`.
- [ ] **AC5** `bun run adr:list diarization` prints ADR `0092` and `bun test ./scripts/adr-list.test.ts` exits `0`.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd packages/overlay-core run check-types
bun --cwd packages/overlay-core run lint
bun --cwd packages/overlay-core run test
bun run adr:list diarization
bun test ./scripts/adr-list.test.ts
```

- **Before fix:** `event-log.test.ts` invalid-`voiceId` test fails; `speakers.test.ts` fails with module not found.
- **After fix:** All six commands exit `0` with zero lint warnings.

## Risks & gotchas

- **Dual export maps in `overlay-core`:** Missing `publishConfig.exports` or `tsdown.config.ts` causes `turbo run build` or downstream imports to fail; update all three places in U3.
- **ADR parser strictness:** `scripts/adr-list.ts` requires `# ADR 0092 — ...` and a bulleted `- **Status:** ...` line.

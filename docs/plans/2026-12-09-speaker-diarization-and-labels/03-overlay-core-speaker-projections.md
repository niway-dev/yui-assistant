# 03 — Propagate speaker voice IDs and labels across all overlay-core projections

| Field                  | Value                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `03`                                                                                                                                |
| **Priority**           | `P0`                                                                                                                                |
| **Wave**               | `Wave 2`                                                                                                                            |
| **Risk**               | 🟡 Medium                                                                                                                           |
| **Depends on**         | `01`                                                                                                                                |
| **Blocks**             | `06`, `07`                                                                                                                          |
| **Surface / Evidence** | `None (non-UI)`                                                                                                                     |
| **Workers**            | `Sonnet medium` (projections/recap schema) + `Haiku high` (existing test updates) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/overlay-core-speaker-projections`                                                                                             |

## Problem & evidence

Every pure transcript projection in `packages/overlay-core` groups turns and formats speaker prefixes using `event.speaker` (`"me" | "them"`) alone, merging consecutive turns from different people on the same channel into a single block.

**Verified on HEAD (`55a1db7b`):**

- `packages/overlay-core/src/thread-view.ts:61-68,240-280` (`SpeechThreadRow`, `projectThread`): merges adjacent speech events whenever `lastSpeech?.speaker === event.speaker` (`:244`).
- `packages/overlay-core/src/bounded-transcript.ts:15-27,83-134` (`TranscriptTurn`, `mergeTurns`, `renderTurns`): merges on `last.speaker === event.speaker` (`:114`) and prints `${turn.speaker}: ${turn.text}` (`:131`).
- `packages/overlay-core/src/transcript-md.ts:91-94` (`renderTranscriptMarkdown`): hardcodes `event.speaker === "me" ? "Me" : "Them"`.
- `packages/overlay-core/src/call-recap.ts:70-140,268-303` (`RecapBodySchema`, `buildRecapSegments`, `formatRecapLine`): hardcodes `ME`/`THEM` and has no `ownerLabel` on `RecapOpenItem` / `RecapActionItem`.
- `packages/overlay-core/src/call-recap-run.ts:217` (`runCallRecap`): passes only `(events, input.edits)` to `buildRecapSegments`.
- `packages/overlay-core/src/digest.ts:105-153,174-246` (`buildDigestTranscript`, `RunDigestDeps`, `runSessionDigest`): prints `${event.speaker}: ${event.text}` (`:114`) and calls `buildDigestTranscript(events)` (`:244`) with no speaker loader on `RunDigestDeps`.
- `packages/overlay-core/src/session-store.ts:346-348,417-429` (`closeSession`, `regenerateTranscript`): calls `renderTranscriptMarkdown(info, events)` with no speaker map.

**Concrete failure:** When Speaker 1 says "hola" and Speaker 2 immediately replies "hola" on `them`, `projectThread` and `mergeTurns` collapse both into one `THEM` bubble (`hola hola`), and Ask, Recap, Digest, and `transcript.md` lose who spoke.

## Objective & scope

**Goal:** Thread optional `SessionSpeakers` through every pure projection in `packages/overlay-core` so turns split on effective `voiceId`, prompts and Markdown render resolved speaker labels, and `RecapBody` supports optional `ownerLabel` with full backward compatibility.

**In scope:**

- `thread-view.ts`: add optional `speakers?: SessionSpeakers | null` on `ThreadProjectionOptions`, optional `voiceId?: VoiceId` and `resolvedSpeaker?: ResolvedVoice` on `SpeechThreadRow` (populated on every projected speech row; kept optional on the type so existing hand-crafted test fixtures remain type-compatible!), and split merges on `voiceId`.
- `bounded-transcript.ts`: add optional `speakers?: SessionSpeakers | null` on `BoundedTranscriptOptions` and `mergeTurns`; resolve over full `events` before `cutoffMs` slicing; split turns on `voiceId`; render via `formatSpeakerPromptLabel`.
- `transcript-md.ts`, `digest.ts`, `session-store.ts`: accept optional trailing `speakers?: SessionSpeakers | null`; `transcript-md.ts` uses `formatSpeakerTextLabel`, `digest.ts` uses `formatSpeakerPromptLabel`.
- `call-recap.ts` + `call-recap-run.ts`: accept optional `speakers?: SessionSpeakers | null` on `CallRecapInput` and `buildRecapSegments`; render `[n] <label>: <text>`; add optional `owner_label` -> `ownerLabel?: string` on `RecapOpenItem` and `RecapActionItem`.

**Out of scope:**

- Reading `speakers.json` from disk inside `apps/desktop` — owned by Issues `04` and `06`.
- React UI rendering — owned by Issues `06` and `07`.

## Solution design

### Files to touch

| Action | Path                                                   | Responsibility                                                                                                                                                                                                                      |
| ------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modify | `packages/overlay-core/src/thread-view.ts`             | Add `speakers?` option, `voiceId?` + `resolvedSpeaker?` on `SpeechThreadRow`, split merge on `voiceId`                                                                                                                              |
| Modify | `packages/overlay-core/src/bounded-transcript.ts`      | Add `speakers?` to `BoundedTranscriptOptions` & `mergeTurns`, split on `voiceId`, render prompt label                                                                                                                               |
| Modify | `packages/overlay-core/src/transcript-md.ts`           | Add optional trailing `speakers?: SessionSpeakers \| null` to `renderTranscriptMarkdown`                                                                                                                                            |
| Modify | `packages/overlay-core/src/call-recap.ts`              | Add `speakers?` to `buildRecapSegments`, `speakerLabel?` on `RecapSegment`, optional `ownerLabel` on `RecapBodySchema` + `recapBodyFileSchema` + `RECAP_JSON_SHAPE` + `RECAP_RULES`                                                 |
| Modify | `packages/overlay-core/src/call-recap-run.ts`          | Add `speakers?: SessionSpeakers \| null` to `CallRecapInput` and forward to `buildRecapSegments`                                                                                                                                    |
| Modify | `packages/overlay-core/src/digest.ts`                  | Add optional trailing `speakers?` to `buildDigestTranscript` and optional `loadSpeakers?: (sessionId: string) => Promise<SessionSpeakers \| null>` to `RunDigestDeps` (called in `runSessionDigest` before `buildDigestTranscript`) |
| Modify | `packages/overlay-core/src/session-store.ts`           | Add optional trailing `speakers?: SessionSpeakers \| null` to `closeSession` and `regenerateTranscript`                                                                                                                             |
| Modify | `packages/overlay-core/src/thread-view.test.ts`        | Test same-channel distinct `voiceId`s stay separate; merged `voiceId`s merge                                                                                                                                                        |
| Modify | `packages/overlay-core/src/bounded-transcript.test.ts` | Test multi-speaker turn splitting and `them (Ana):` / `me:` prompt formatting                                                                                                                                                       |
| Modify | `packages/overlay-core/src/call-recap.test.ts`         | Test `[1] Ana:` formatting, `owner_label` -> `ownerLabel`, and legacy recap compat                                                                                                                                                  |
| Modify | `packages/overlay-core/src/transcript-md.test.ts`      | Test `**Ana**` and `**Speaker 2**` markdown rendering with `speakers`                                                                                                                                                               |

### Contracts, interfaces and options

```ts
// thread-view.ts
export interface ThreadProjectionOptions {
  speechMergeWindowMs?: number;
  speechSoftSpanMs?: number;
  speechHardSpanMs?: number;
  speakers?: SessionSpeakers | null;
}
export interface SpeechThreadRow {
  kind: "speech";
  speaker: Speaker;
  /** Always populated by projectThread; optional on the type so external unit test fixtures need no changes. */
  voiceId?: VoiceId;
  resolvedSpeaker?: ResolvedVoice;
  text: string;
  startedAt: number;
  endedAt: number;
  echo?: true;
}

// bounded-transcript.ts
export interface BoundedTranscriptOptions {
  cutoffMs: number | null;
  windowMs: number;
  maxTurns: number;
  maxChars: number;
  focusTurns: number;
  checkpoint?: TranscriptCheckpoint | null;
  speakers?: SessionSpeakers | null;
}
export interface TranscriptTurn {
  speaker: Speaker;
  voiceId?: VoiceId;
  speakerLabel?: string;
  text: string;
  startMs: number;
  endMs: number;
  gap?: true;
}
export function mergeTurns(
  events: readonly SessionEvent[],
  cutoffMs: number | null,
  speakers?: SessionSpeakers | null,
): TranscriptTurn[];
// Resolves resolveSessionSpeakers(events, speakers) BEFORE cutoffMs filtering so speaker numbers stay stable across the call.

// transcript-md.ts
export function renderTranscriptMarkdown(
  session: TranscriptSessionInfo,
  events: readonly SessionEvent[],
  speakers?: SessionSpeakers | null,
): string; // uses formatSpeakerTextLabel(voice) -> "Me" | "Them" | "Ana" | "Speaker 2"

// digest.ts
export function buildDigestTranscript(
  events: readonly SessionEvent[],
  speakers?: SessionSpeakers | null,
): string; // uses formatSpeakerPromptLabel(voice) -> "me" | "them" | "them (Ana)" | "them (Speaker 2)"
// RunDigestDeps (:126-153) gains: loadSpeakers?: (sessionId: string) => Promise<SessionSpeakers | null>;
// runSessionDigest (:243-244) awaits `const speakers = deps.loadSpeakers ? await deps.loadSpeakers(sessionId).catch(() => null) : null;` and passes to `buildDigestTranscript(events, speakers)`.

// session-store.ts (imported in desktop's session-manager.ts as `closeSessionOnDisk`)
// closeSession(sessionsRoot, sessionId, endedAt, endReason?, speakers?: SessionSpeakers | null)
// regenerateTranscript(sessionsRoot, sessionId, speakers?: SessionSpeakers | null)

// call-recap.ts & call-recap-run.ts
// CallRecapInput gains: speakers?: SessionSpeakers | null;
// RecapSegment gains optional `speakerLabel?: string` (always set by buildRecapSegments; optional on type so literal fixtures stay compatible; formatRecapLine falls back to ME/THEM if absent).
// buildRecapSegments(events, edits?, speakers?: SessionSpeakers | null): RecapSegment[];
// Resolves resolveSessionSpeakers(events, speakers) over raw `events` before filtering empty edited segments so speaker numbers stay stable.
// formatRecapSpeakerLabel(voice):
//   if voice.customName -> voice.customName ("Ana")
//   else if voice.speakerNumber !== null -> `${voice.channel === "me" ? "ME" : "THEM"} · Speaker ${voice.speakerNumber}`
//   else -> voice.channel === "me" ? "ME" : "THEM"
// RecapBodySchema (:82-124) open_items/action_items accept `owner_label: optionalText` -> normalized trimmed `ownerLabel?: string`.
// recapBodyFileSchema (:195-219) open_items/action_items accept optional `ownerLabel: z.string().optional()` so stored recaps round-trip `ownerLabel` and legacy recaps parse cleanly.
// RECAP_JSON_SHAPE (:361-368) adds optional `"owner_label": string | null` on open_items/action_items, and RECAP_RULES (:373) replaces the existing line with: `- ME is the person using the app; THEM is everyone else on the call. Speakers may be labelled ME, THEM, Speaker N, or a person's name; never invent participant names, and when an open_item or action_item has a named or numbered speaker owner, also set optional owner_label to that exact label.`
```

### Edge cases

| Case                                                                          | Expected behavior                                                                                                       |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Callers pass no `speakers` and events have no `voiceId`                       | Output strings of `bounded-transcript`, `transcript-md`, `call-recap`, and `digest` are byte-for-byte identical to HEAD |
| Two `them` events 500 ms apart with `voiceId: "them:1"` and `"them:2"`        | `projectThread` emits two `SpeechThreadRow`s; `mergeTurns` emits two turns                                              |
| Two `them` events 500 ms apart where `speakers.merges["them:2"] === "them:1"` | Both resolve to `"them:1"` and merge normally within the window                                                         |
| `cutoffMs` trims an earlier `them:1` event while `them:2` remains             | Because `resolveSessionSpeakers` runs on full `events` first, `them:2` keeps its stable `"them (Speaker 2)"` label      |
| Model returns `owner_label: "  "` or `owner_label: null`                      | Normalized to `ownerLabel: undefined` (omitted from `RecapBody`)                                                        |
| Stored legacy `recaps/v1.json` without `ownerLabel`                           | Parses cleanly with `ownerLabel: undefined`                                                                             |

### Existing code to reuse

- `packages/overlay-core/src/thread-view.ts:240-280` (`projectThread` speech merge): add `lastSpeech?.voiceId === voice.voiceId` to `sameSpeaker`.
- `packages/overlay-core/src/bounded-transcript.ts:83-134` (`mergeTurns`, `renderTurns`): add `last.voiceId === voice.voiceId` check.
- `packages/overlay-core/src/call-recap.ts:75-160,268-303,370-376`: extend `RecapBodySchema` and `RECAP_RULES`.

## Decisions

| Decision                                                                                                             | Chosen                                                                                             | Rejected                                                                                   | Owner         | Status  |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------- | ------- |
| Keep `voiceId?` and `resolvedSpeaker?` optional on `SpeechThreadRow` type (always set at runtime by `projectThread`) | Zero breakage on hand-crafted test fixtures in `apps/desktop` while runtime rows always carry them | Making them required breaks unrelated desktop test fixtures in Wave 2                      | agent-default | settled |
| Resolve speakers over full `events` before `cutoffMs` slicing                                                        | Speaker numbers never shift as a long call rolls past the 15-min bounded window                    | Resolving only on the sliced window shifts `Speaker 2` to `them` when `Speaker 1` ages out | agent-default | settled |

## Execution units

### U1 — Update `thread-view.ts` and `bounded-transcript.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `packages/overlay-core/src/thread-view.ts:43-70,174-285`, `packages/overlay-core/src/thread-view.test.ts:1-60`, `packages/overlay-core/src/bounded-transcript.ts:15-145`, `packages/overlay-core/src/bounded-transcript.test.ts:1-60`
- **TDD first:** Add failing tests in `thread-view.test.ts` and `bounded-transcript.test.ts` asserting two `them` events 1 s apart with `voiceId: "them:1"` vs `"them:2"` stay separate and render `them (Speaker 1):` / `them (Ana):`, while merged voices merge. Confirm failure.
- **Edit:** Resolve speakers via `resolveSessionSpeakers(events, speakers)` and split turns/bubbles on `voice.voiceId` (update existing exact `toEqual` assertions in `thread-view.test.ts` and `bounded-transcript.test.ts:31-47` to include or match `voiceId`/`speakerLabel`/`resolvedSpeaker`).
- **Check:** `bun --cwd packages/overlay-core exec vitest run src/thread-view.test.ts src/bounded-transcript.test.ts` → exit `0`.
- **Stop & escalate if:** `packages/overlay-core/src/speakers.ts` from Issue `01` is missing or has different export names.

### U2 — Update `call-recap.ts`, `call-recap-run.ts`, `transcript-md.ts`, `digest.ts`, and `session-store.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `packages/overlay-core/src/call-recap.ts:70-225,234-305,360-380`, `packages/overlay-core/src/call-recap.test.ts:1-60`, `packages/overlay-core/src/call-recap-run.ts:60-110,200-230`, `packages/overlay-core/src/transcript-md.ts:46-98`, `packages/overlay-core/src/transcript-md.test.ts:1-60`, `packages/overlay-core/src/digest.ts:100-185,235-255`, `packages/overlay-core/src/session-store.ts:314-352,415-430`
- **TDD first:** Add failing tests in `call-recap.test.ts` (`[1] Ana: hi`, `owner_label: "Ana"` -> `ownerLabel: "Ana"`, legacy recap without `ownerLabel`) and `transcript-md.test.ts` (`**Ana**`). Confirm failure.
- **Edit:** Thread optional `speakers?: SessionSpeakers | null` through all five files and normalize `owner_label` -> `ownerLabel`.
- **Check:** `bun --cwd packages/overlay-core run test` → exit `0`.
- **Stop & escalate if:** Any existing snapshot test breaks for single-speaker calls with `speakers` omitted.

### U3 — Independent verification & downstream desktop typecheck (`Sonnet medium` / `Hydrogen medium`)

- **Read:** Full branch diff against `AC1..AC4`.
- **Edit:** Fix any finding within `### Files to touch` and re-run `## Verification`.
- **Check:** All commands in `## Verification` exit `0`.
- **Stop & escalate if:** `apps/desktop` `check-types` fails due to a breaking signature change.

## Acceptance criteria

- [ ] **AC1** `projectThread` and `mergeTurns` never merge consecutive speech events with different resolved `voiceId`s, and do merge them when `merges` maps them to the same canonical `voiceId`.
- [ ] **AC2** All projections produce identical output text to HEAD when `speakers` is omitted and events have no `voiceId`.
- [ ] **AC3** `buildBoundedTranscript`, `buildDigestTranscript`, `renderTranscriptMarkdown`, and `buildRecapSegments` render custom names (`Ana`) and multi-voice labels (`Speaker 1`, `Speaker 2`).
- [ ] **AC4** `RecapBodySchema` parses optional `owner_label` into `ownerLabel?: string` while accepting legacy recap JSON, and `apps/desktop` passes `check-types`.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd packages/overlay-core run check-types
bun --cwd packages/overlay-core run lint
bun --cwd packages/overlay-core run test
bun --cwd apps/desktop run check-types
```

- **Before fix:** Multi-speaker `them:1`/`them:2` events merge into one row/turn; `owner_label` is stripped by Zod.
- **After fix:** All five commands exit `0`.

## Risks & gotchas

- **Prompt length budget:** `bounded-transcript.ts` measures `renderTurns(...)` directly (`:150-173`), so longer `them (Ana): ` prefixes stay within `maxChars` automatically.
- **Downstream compatibility:** Keeping `voiceId?` and `resolvedSpeaker?` optional on `SpeechThreadRow` preserves all existing desktop unit tests until Issue `06` wires UI rendering.

# 04 — Add speakers.json atomic store, IPC handlers, suggestions, and preload contract

| Field                  | Value                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `04`                                                                                                                                         |
| **Priority**           | `P0`                                                                                                                                         |
| **Wave**               | `Wave 2`                                                                                                                                     |
| **Risk**               | 🟡 Medium                                                                                                                                    |
| **Depends on**         | `01`, `02`                                                                                                                                   |
| **Blocks**             | `06`, `07`, `08`                                                                                                                             |
| **Surface / Evidence** | `None (non-UI)`                                                                                                                              |
| **Workers**            | `Sonnet medium` (IPC store/validation/tests) + `Haiku high` (channel/preload/index wiring) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/session-speakers-store-ipc`                                                                                                            |

## Problem & evidence

Desktop has an atomic sidecar store for transcript review (`review.json` in `session-review.ipc.ts`), but no sidecar store, IPC channels, preload bridge, or Thread/Profile name-suggestion query for per-call speaker state (`speakers.json`).

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/src/shared/types/ipc.ts:447-449`: exposes `sessionReviewGet` and `sessionReviewPatch`; no `sessionSpeakers*` or `diarization*` channels exist.
- `apps/desktop/src/shared/types/electron-api.ts:568-571`: exposes `DesktopApi.sessionReview`; no `sessionSpeakers` or `diarization` namespaces exist.
- `apps/desktop/src/preload/index.ts:484-488`: exposes `sessionReview` on `window.api`; no speaker bridge exists.
- `apps/desktop/src/main/ipc/session-review.ipc.ts:34-155`: implements per-session serialized atomic writes storing plain JSON with `readRevisioned` / `writeAtomicRevisioned` (where `revision` is the file stat token, not a JSON envelope) and `isValidSessionId`.
- `apps/desktop/src/main/index.ts:132,606-620`: defines `broadcastToAllWindows(channel: string, payload: unknown): void` (`:132`), registers `registerSessionReviewIpc({ sessionsRoot })`, and passes `broadcast: broadcastToAllWindows` to `registerScriptsIpc` (`:608`) and `registerChecklistIpc` (`:619`).
- `apps/desktop/src/renderer/src/test/fake-api.ts:1-60`: constructs a complete `DesktopApi` stub for all desktop renderer tests.

**Concrete failure:** Renderer surfaces cannot read, rename, merge, reassign, or subscribe to `speakers.json`, and main cannot persist Stage B refinement results or suggest speaker names from recent Thread/Profile calls.

## Objective & scope

**Goal:** Add shared speaker/diarization IPC types, channels, preload bridge, and `session-speakers.ipc.ts` (atomic plain-JSON `sessions/<id>/speakers.json` store with rename, segment override, cluster merge/unmerge, `broadcastToAllWindows` on change, and Thread/Profile name suggestions).

**In scope:**

- Create `apps/desktop/src/shared/types/speakers.ts` defining `SessionSpeakersPatch`, `SessionSpeakersPatchBody` (distributive `Omit` helper), `applySpeakerPatch` (pure, shared by main IPC and renderer `fake-api.ts` with zero Node/Electron imports), `SpeakerSuggestionsRequest`, `DiarizationModelState`, and `DiarizationRedetectRequest`.
- Add 9 `sessionSpeakers*` / `diarization*` channels to `IPC_CHANNELS` (`ipc.ts`), `sessionSpeakers` + `diarization` namespaces to `DesktopApi` (`electron-api.ts`), re-exports to `shared/types/index.ts`, and `preload/index.ts` bridge methods.
- Create `apps/desktop/src/main/ipc/session-speakers.ipc.ts` + `.test.ts` exposing `SESSION_SPEAKERS_FILENAME`, `readSessionSpeakers`, `readSessionSpeakersAtDir`, `writeSessionSpeakersRefinement`, `applySpeakerPatch`, `collectSpeakerSuggestions`, and `registerSessionSpeakersIpc`.
- Register `registerSessionSpeakersIpc({ sessionsRoot, broadcast: broadcastToAllWindows })` in `apps/desktop/src/main/index.ts`.

**Out of scope:**

- Implementing `diarization:model-*` IPC handlers (Issue `08`) or `diarization:redetect` IPC handler (Issue `10`) — leave those 4 channels unregistered in main until `08` and `10` register them (no stub handlers in `04`).
- Renderer hooks and UI components — owned by Issues `06`, `07`, `08`.

## Solution design

### Files to touch

| Action | Path                                                     | Responsibility                                                                                                                                                   |
| ------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create | `apps/desktop/src/shared/types/speakers.ts`              | `SessionSpeakersPatch`, `SessionSpeakersPatchBody`, pure `applySpeakerPatch`, `SpeakerSuggestionsRequest`, `DiarizationModelState`, `DiarizationRedetectRequest` |
| Modify | `apps/desktop/src/shared/types/ipc.ts`                   | Add 9 `sessionSpeakers*` / `diarization*` entries to `IPC_CHANNELS`                                                                                              |
| Modify | `apps/desktop/src/shared/types/electron-api.ts`          | Add `sessionSpeakers` and `diarization` namespaces to `DesktopApi`                                                                                               |
| Modify | `apps/desktop/src/shared/types/index.ts`                 | Re-export `speakers.ts`, `overlay-core/speakers` symbols, and `diarization-catalog` symbols                                                                      |
| Modify | `apps/desktop/src/preload/index.ts`                      | Expose `sessionSpeakers` and `diarization` IPC methods on `window.api`                                                                                           |
| Modify | `apps/desktop/src/renderer/src/test/fake-api.ts`         | Add default `sessionSpeakers` and `diarization` stubs to `DesktopApi` test fake so all renderer tests compile and run                                            |
| Create | `apps/desktop/src/main/ipc/session-speakers.ipc.ts`      | Atomic `speakers.json` store, validation, patch ops, suggestions scanner, and `session:speakers-changed` broadcast                                               |
| Create | `apps/desktop/src/main/ipc/session-speakers.ipc.test.ts` | Unit tests for rename, override, merge, unmerge, corrupt-file recovery, validation, and Thread-first suggestions                                                 |
| Modify | `apps/desktop/src/main/index.ts`                         | Call `registerSessionSpeakersIpc({ sessionsRoot, broadcast: broadcastToAllWindows })` beside `registerSessionReviewIpc`                                          |

### Contracts, interfaces and options

```ts
// IPC_CHANNELS additions (apps/desktop/src/shared/types/ipc.ts)
sessionSpeakersGet: "session:speakers-get",
sessionSpeakersPatch: "session:speakers-patch",
sessionSpeakersChanged: "session:speakers-changed",
sessionSpeakerSuggestions: "session:speaker-suggestions",
diarizationModelStatus: "diarization:model-status",
diarizationModelDownload: "diarization:model-download",
diarizationModelCancel: "diarization:model-cancel",
diarizationModelProgressChanged: "diarization:model-progress-changed",
diarizationRedetect: "diarization:redetect",

// apps/desktop/src/shared/types/speakers.ts
export type SessionSpeakersPatchBody =
  | { op: "rename"; voiceId: VoiceId; name: string | null }
  | { op: "override"; key: string; voiceId: VoiceId | null }
  | { op: "merge"; from: VoiceId; into: VoiceId }
  | { op: "unmerge"; voiceId: VoiceId };
export type SessionSpeakersPatch = SessionSpeakersPatchBody & { sessionId: string };
export interface SpeakerSuggestionsRequest { profileSlug: string; meetingSlug?: string | null; }
export interface DiarizationModelState {
  id: string; installed: boolean; totalBytes: number; binaryReady: boolean;
  progress: { receivedBytes: number; totalBytes: number } | null;
}
export interface DiarizationRedetectRequest {
  sessionId: string;
  numSpeakersHint?: { me?: number | null; them?: number | null };
}
```

Exact re-exports added to `apps/desktop/src/shared/types/index.ts`:

- From `./speakers`: `SessionSpeakersPatch`, `SessionSpeakersPatchBody`, `applySpeakerPatch`, `SpeakerSuggestionsRequest`, `DiarizationModelState`, `DiarizationRedetectRequest`.
- From `@invisible-assistant/overlay-core/session-context`: `VoiceId`, `isVoiceId`.
- From `@invisible-assistant/overlay-core/speakers`: `SessionSpeakers`, `SpeakerLabelEntry`, `DiarizationStatus`, `ResolvedVoice`, `ResolvedSessionSpeakers`, `emptySessionSpeakers`, `speechSpeakerKey`, `resolveSegmentVoiceId`, `resolveSessionSpeakers`, `formatSpeakerTextLabel`, `formatSpeakerPromptLabel`.
- From `../models/diarization-catalog`: `DIARIZATION_CATALOG`, `diarizationTotalBytes`, `diarizationFileByRole`, `type DiarizationCatalog`, `type DiarizationModelFile`, `type DiarizationModelRole`.

`DesktopApi` (`electron-api.ts`) & `preload/index.ts`:

- `sessionSpeakers: { get(sessionId: string): Promise<SessionSpeakers>; patch(patch: SessionSpeakersPatch): Promise<SessionSpeakers>; suggestions(req: SpeakerSuggestionsRequest): Promise<string[]>; onChanged(cb: (sessionId: string) => void): () => void; }`
- `diarization: { modelStatus(): Promise<DiarizationModelState>; downloadModel(): Promise<{ started: boolean }>; cancelModelDownload(): Promise<void>; onModelProgress(cb: (state: DiarizationModelState) => void): () => void; redetect(req: DiarizationRedetectRequest): Promise<{ started: boolean }>; }`

`session-speakers.ipc.ts` exports:

- `SESSION_SPEAKERS_FILENAME = "speakers.json"` (plain JSON `SessionSpeakers`, written with `writeAtomicRevisioned`).
- `readSessionSpeakersAtDir(dir: string): Promise<SessionSpeakers>` (used by `ask-session.ts` which holds `getSessionDir()`).
- `readSessionSpeakers(sessionsRoot: string, sessionId: string): Promise<SessionSpeakers>` (delegates to `readSessionSpeakersAtDir(sessionDir(sessionsRoot, sessionId))`).
- `writeSessionSpeakersRefinement(sessionsRoot: string, sessionId: string, update: (current: SessionSpeakers) => SessionSpeakers, broadcast?: (channel: string, payload: unknown) => void): Promise<SessionSpeakers>` (serialized on the same per-session queue; checks `stat(dir).isDirectory()` and throws `Error("speakers: no stored session " + sessionId)` if missing; broadcasts `IPC_CHANNELS.sessionSpeakersChanged, sessionId`).
- `applySpeakerPatch(current: SessionSpeakers, patch: SessionSpeakersPatch): SessionSpeakers` (exported from `src/shared/types/speakers.ts` and re-exported from `session-speakers.ipc.ts`; pure, clones nested maps, safe to import under `tsconfig.web.json`).
- `collectSpeakerSuggestions(sessionsRoot: string, req: SpeakerSuggestionsRequest): Promise<string[]>`.
- `registerSessionSpeakersIpc(options: { sessionsRoot: string; broadcast: (channel: string, payload: unknown) => void }): void`.
- `fake-api.ts` (`installFakeApi(initial)` inline options at `:268-386`): add optional `sessionSpeakers?: Partial<DesktopApi["sessionSpeakers"]>` and `diarization?: Partial<DesktopApi["diarization"]>` method overrides merged over stateful defaults: `sessionSpeakers` backed by an in-memory `Map<string, SessionSpeakers>` (`get` -> `emptySessionSpeakers()`, `patch` -> imports `applySpeakerPatch` from `@shared/types` + notifies `onChanged` listeners, `suggestions` -> `[]`, `onChanged` -> listener set), and `diarization` (`modelStatus` -> `{ id: DIARIZATION_CATALOG.id, installed: false, totalBytes: diarizationTotalBytes(DIARIZATION_CATALOG), binaryReady: false, progress: null }`, `downloadModel` -> `{ started: true }`, `cancelModelDownload` -> `void`, `onModelProgress` -> listener set, `redetect` -> `{ started: true }`).

### Edge cases

| Case                                                                                         | Expected behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or partially corrupt `speakers.json`                                                 | JSON parse failure returns `emptySessionSpeakers()`; valid JSON object drops invalid individual entries per map (`refined`, `overrides`, `merges`, `labels`) and defaults missing/invalid `refinement` fields                                                                                                                                                                                                                                                                                                             |
| `rename` with `null` or whitespace-only string                                               | Deletes `labels[voiceId]`; invalid `voiceId` throws `Error("session:speakers-patch: invalid voiceId")`; valid name trims first, rejects `> 60` chars or `/[\u0000-\u001f\u007f]/` with `Error("session:speakers-patch: invalid name")`, preserves existing `labels[voiceId]?.colorIndex`                                                                                                                                                                                                                                  |
| `merge` with `from === into`, cross-channel, non-`VoiceId`, or cycle                         | Throws `Error("session:speakers-patch: cannot merge across channels, self, or cycle")` when `from === into`, channels differ, `!isVoiceId`, or `canonicalVoiceId(into, merges) === from`; stores `merges[from] = canonicalVoiceId(into, merges)`                                                                                                                                                                                                                                                                          |
| `unmerge`                                                                                    | Validates `isVoiceId(voiceId)` (else throws `Error("session:speakers-patch: invalid voiceId")`) and deletes `merges[voiceId]` only                                                                                                                                                                                                                                                                                                                                                                                        |
| `override` with malformed `key` (must match `/^\d+:(me\|them)$/`) or cross-channel `voiceId` | Malformed `key` throws `Error("session:speakers-patch: invalid segment key")`; non-null `voiceId` must pass `isVoiceId` and match `key` channel (else throws `Error("session:speakers-patch: override voiceId must match segment channel")`); `voiceId: null` deletes `overrides[key]`                                                                                                                                                                                                                                    |
| `collectSpeakerSuggestions`                                                                  | Invalid/empty `req.profileSlug` throws `Error("session:speaker-suggestions: profileSlug is required")`; trims `meetingSlug` (whitespace -> `null`); calls `listSessions(sessionsRoot)` (newest first), filters to sessions matching `meetingSlug` OR `profileSlug`, scans up to 30 most recent matching sessions, orders `meetingSlug`-matched sessions first (even if also matching `profileSlug`) then `profileSlug`-only sessions, deduplicates case-insensitively keeping first-seen casing in rank order, caps at 20 |
| Patch on non-existent session directory                                                      | Throws `Error("session:speakers-patch: no stored session " + sessionId)` (matching `session-review.ipc.ts:61`)                                                                                                                                                                                                                                                                                                                                                                                                            |

### Existing code to reuse

- `apps/desktop/src/main/ipc/session-review.ipc.ts:34-155`: mirror per-session serialization, `readRevisioned`/`writeAtomicRevisioned`, `parseReview` fault-tolerance, and `isValidSessionId`.
- `packages/overlay-core/src/session-store.ts:395-414` (`listSessions`): returns `SessionSummary[]` with `sessionId`, `profileSlug`, `meetingSlug`, `startedAt`.
- `apps/desktop/src/preload/index.ts:255-270` (`onModelProgress`): mirror exact `ipcRenderer.on` + `removeListener` unsubscribe helper.

## Decisions

| Decision                                                                                                      | Chosen                                                                                           | Rejected                                                                         | Owner         | Status  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------- | ------- |
| Declare all `diarization*` channels and `DesktopApi` methods in Issue `04` (handlers registered in `08`/`10`) | Keeps Waves 3–5 completely collision-free on `ipc.ts`, `electron-api.ts`, and `preload/index.ts` | Splitting channel declarations across `04`, `08`, `10` forces extra serial waves | agent-default | settled |
| Derive name suggestions from recent `speakers.json` files (max 30 matching sessions, max 20 names)            | Zero extra metadata schema on profiles/threads; works automatically once someone is named        | Separate `participants.json` on every profile adds sync bugs                     | user          | settled |

## Execution units

### U1 — Add shared types, IPC channels, `DesktopApi`, and preload bridge (`Haiku high` / `Hydrogen low`)

- **Read:** `apps/desktop/src/shared/types/ipc.ts:440-469`, `apps/desktop/src/shared/types/electron-api.ts:560-584`, `apps/desktop/src/shared/types/index.ts:118-135,345-363`, `apps/desktop/src/preload/index.ts:255-270,480-515`, `apps/desktop/src/renderer/src/test/fake-api.ts:265-390`
- **TDD first:** Run `bun --cwd apps/desktop run check-types` as baseline.
- **Edit:** Create `apps/desktop/src/shared/types/speakers.ts`; update `ipc.ts`, `electron-api.ts`, `shared/types/index.ts`, `preload/index.ts`, and `fake-api.ts` (adding default `sessionSpeakers` and `diarization` stubs).
- **Check:** `bun --cwd apps/desktop run check-types` → exit `0`.
- **Stop & escalate if:** Any test file besides `fake-api.ts` constructs a complete `DesktopApi` object and fails `check-types`.

### U2 — Implement `session-speakers.ipc.ts`, unit tests, and register in `main/index.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/main/ipc/session-review.ipc.ts:1-155`, `packages/overlay-core/src/session-store.ts:395-414`, `apps/desktop/src/main/index.ts:130-145,604-625`
- **TDD first:** Create `apps/desktop/src/main/ipc/session-speakers.ipc.test.ts` testing all 7 rows in `### Edge cases` plus `readSessionSpeakersAtDir`, `writeSessionSpeakersRefinement`, and `broadcast` invocation. Confirm failure.
- **Edit:** Create `apps/desktop/src/main/ipc/session-speakers.ipc.ts` and register `registerSessionSpeakersIpc({ sessionsRoot, broadcast: broadcastToAllWindows })` in `apps/desktop/src/main/index.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/main/ipc/session-speakers.ipc.test.ts` → exit `0`.
- **Stop & escalate if:** `broadcastToAllWindows` signature in `apps/desktop/src/main/index.ts:132` differs from `(channel: string, payload: unknown) => void`.

### U3 — Independent verification (`Sonnet medium` / `Hydrogen medium`)

- **Read:** Full branch diff against `AC1..AC4`.
- **Edit:** Fix any finding within `### Files to touch` and re-run `## Verification`.
- **Check:** All commands in `## Verification` exit `0`.
- **Stop & escalate if:** Any fix touches files belonging to Issues `03` or `05`.

## Acceptance criteria

- [ ] **AC1** `session:speakers-get` returns `emptySessionSpeakers()` when missing/corrupt and returns persisted plain JSON after patches.
- [ ] **AC2** `session:speakers-patch` atomically applies `rename`, `override`, `merge`, and `unmerge`, rejects invalid/cross-channel/cyclic patches without mutating disk, and broadcasts `session:speakers-changed`.
- [ ] **AC3** `session:speaker-suggestions` ranks matching `meetingSlug` names ahead of `profileSlug`-only names across up to 30 recent sessions, deduplicated case-insensitively and capped at 20.
- [ ] **AC4** `apps/desktop` typechecks cleanly on both `tsconfig.node.json` and `tsconfig.web.json`.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd apps/desktop exec vitest run src/main/ipc/session-speakers.ipc.test.ts
bun --cwd apps/desktop run check-types
```

- **Before fix:** `session-speakers.ipc.test.ts` fails (module not found).
- **After fix:** All three commands exit `0`.

## Risks & gotchas

- **No path input over IPC:** Validate `sessionId` via `isValidSessionId` and derive paths solely through `sessionDir(sessionsRoot, sessionId)`.
- **Distributive patch union:** Use `SessionSpeakersPatchBody` (never `Omit<SessionSpeakersPatch, "sessionId">`) in renderer hooks so TypeScript preserves discriminated union narrowing on `op`.

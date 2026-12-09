# 06 — Wire speaker labels into live panel, inline rename, Ask, Recap input, and session close

| Field                  | Value                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `06`                                                                                                                                        |
| **Priority**           | `P0`                                                                                                                                        |
| **Wave**               | `Wave 3`                                                                                                                                    |
| **Risk**               | 🟡 Medium                                                                                                                                   |
| **Depends on**         | `02`, `03`, `04`                                                                                                                            |
| **Blocks**             | `10`                                                                                                                                        |
| **Surface / Evidence** | `Requires before+after capture via cs-capture-evidence (Live Panel Thread tab + History Call Record)`                                       |
| **Workers**            | `Sonnet medium` (context wiring + popover + tests) + `Haiku high` (prop threading/styles) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/live-panel-speaker-labels`                                                                                                            |

## Problem & evidence

Main-process consumers (`ask-session.ts`, `call-recap-input.ts`, `session-manager.ts`) do not pass `speakers.json` into prompts/transcripts, and the live panel (`ThreadView` / `SpeechBubble` / `RowMeta`) and History copy-transcript (`threadToText`) still render hardcoded `Me`/`Them` with no inline rename affordance.

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/src/main/ai/ask-session.ts:141-145,338-346`: `deps.getSessionDir()` already returns the active session directory (`:142`), and `:340` calls `buildBoundedTranscript(events, ...)` without `speakers`.
- `apps/desktop/src/main/call-recap/call-recap-input.ts:20-35` (`loadCallRecapInput`): reads `review.json`, `checklist.json`, and notes, but not `speakers.json`.
- `apps/desktop/src/main/session/session-manager.ts:19,491-569`: imports `closeSession as closeSessionOnDisk` (`:19`) and calls `runSessionDigest` (`:551-557`) without passing `speakers.json`.
- `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.tsx:33-81` (`PanelSurface`): reads `currentSession` (`sessionId`, `profileSlug`) and mounts `<Panel>`; `PanelProps` (`panel.tsx:59-79`) does not yet receive `profileSlug` / `meetingSlug`.
- `apps/desktop/src/renderer/src/features/history/call-page.tsx:186` and `call-record.tsx:78-160`: `call-page.tsx` mounts `<TranscriptSection>` without passing `sessionId`.
- `apps/desktop/src/renderer/src/features/thread/speech-bubble.tsx:35-71` (`SpeechBubbleImpl`, `areEqual`) and `row-meta.tsx:6-46`: render `t("thread.speakerMe")` / `t("thread.speakerThem")` with no voice label or rename trigger.
- `apps/desktop/src/renderer/src/features/thread/thread-transcript.ts:27-42` (`threadToText`) and `apps/desktop/src/renderer/src/features/history/call-record.tsx:78-160`: format copied transcript as `labels.me` / `labels.them` only.
- `apps/desktop/src/renderer/src/features/thread/thread-view.tsx:99-120` and `apps/desktop/src/renderer/src/features/panel/thread-tab.tsx:30-115`: pass `events` to `<ThreadView>` with no `speakers` or rename callback.

**Concrete failure:** Live Ask answers cannot attribute quotes to `Ana` or `Speaker 2`, and the person cannot click a speaker label in the live panel to name a voice mid-call.

## Objective & scope

**Goal:** Feed `speakers.json` into live Ask, Call Recap input, Digest, `transcript.md` at close, and clipboard copy (`threadToText`); render resolved speaker labels with per-speaker color dots in `ThreadView`/`SpeechBubble`; and add an in-DOM inline rename popover in the live panel (ADR-0073, ADR-0080, ADR-0091).

**In scope:**

- Load `speakers.json` via `readSessionSpeakersAtDir(dir)` in `ask-session.ts` and `readSessionSpeakers` in `call-recap-input.ts` and `session-manager.ts` (passing `speakers` to `closeSessionOnDisk` and `loadSpeakers` to `runSessionDigest`).
- Create `useSessionSpeakers(sessionId, context?)` hook subscribing to `window.api.sessionSpeakers.onChanged` with `useCallback`-memoized `rename` and `patch` (typed with `SessionSpeakersPatchBody`); returns `emptySessionSpeakers()` and `suggestions: []` when `sessionId === null`, and re-fetches both `speakers` and `suggestions` on `onChanged`.
- Create in-DOM `SpeakerLabelPopover` (text input max 60 chars, Thread/Profile suggestion pills clicking to save+close immediately, Save/Enter, Reset, Escape, click-outside close; zero native popups, zero `title`, zero `cursor !important`).
- Render resolved speaker labels and 6-color dot palette in `RowMeta` (`row-meta.tsx` + `row-meta.module.css`) / `SpeechBubble` (keeping legacy non-button `RowMeta` DOM when `onRenameSpeaker` is omitted).
- Thread `profileSlug` / `meetingSlug` from `panel-surface.tsx` -> `panel.tsx` -> `ThreadTab` -> `ThreadView`, and pass `sessionId` from `call-page.tsx` -> `call-record.tsx` (`TranscriptSection`) -> `<ThreadView>` + `threadToText`.

**Out of scope:**

- Call Replay UI (`features/replay/`) — owned by Issue `07`.
- Automatic live voice clustering — owned by Issue `09`.

## Solution design

### Files to touch

| Action | Path                                                                             | Responsibility                                                                                                                                                                                                                                             |
| ------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modify | `apps/desktop/src/main/ai/ask-session.ts`                                        | Guard `const dir = deps.getSessionDir()`; when non-null read `speakers.json` via `readSessionSpeakersAtDir(dir).catch(() => emptySessionSpeakers())` and pass to `buildBoundedTranscript`                                                                  |
| Modify | `apps/desktop/src/main/ai/ask-session.test.ts`                                   | Assert Ask bounded transcript renders `them (Ana):` when `speakers.json` maps `them:1 -> Ana`                                                                                                                                                              |
| Modify | `apps/desktop/src/main/call-recap/call-recap-input.ts`                           | Read `speakers.json` in `loadCallRecapInput` and return `speakers`                                                                                                                                                                                         |
| Modify | `apps/desktop/src/main/call-recap/call-recap-input.test.ts`                      | Update existing exact `.toEqual` assertions (`:45-59`) and assert `loadCallRecapInput` returns parsed `speakers`                                                                                                                                           |
| Modify | `apps/desktop/src/main/session/session-manager.ts`                               | Read `speakers.json` on close (`closeSessionOnDisk`) and pass `loadSpeakers` to `runSessionDigest`                                                                                                                                                         |
| Modify | `apps/desktop/src/main/session/session-manager.test.ts`                          | Assert closed `transcript.md` and digest include named speakers from `speakers.json`                                                                                                                                                                       |
| Create | `apps/desktop/src/renderer/src/features/thread/use-session-speakers.ts`          | Hook loading `speakers.json`, subscribing to `onChanged`, and exposing `rename`, `patch`, `suggestions`                                                                                                                                                    |
| Create | `apps/desktop/src/renderer/src/features/thread/speaker-label-popover.tsx`        | In-DOM `<div role="dialog">` rename popover with suggestion pills, Enter/Esc, outside click                                                                                                                                                                |
| Create | `apps/desktop/src/renderer/src/features/thread/speaker-label-popover.module.css` | Styles using theme CSS tokens (`--popover`, `--border`, `--foreground`); no `cursor !important`                                                                                                                                                            |
| Create | `apps/desktop/src/renderer/src/features/thread/speaker-label-popover.test.tsx`   | Tests rename, suggestion click saves+closes, empty reset, Escape close, no `title`                                                                                                                                                                         |
| Modify | `apps/desktop/src/renderer/src/features/thread/row-meta.tsx`                     | Optional `colorIndex`, `channelPrefix`, and `onLabelClick` (renders `<button>` only when `onLabelClick` is provided)                                                                                                                                       |
| Modify | `apps/desktop/src/renderer/src/features/thread/row-meta.module.css`              | Add 6-slot `--speaker-dot-0`..`--speaker-dot-5` dot styles and button reset (no `cursor !important`)                                                                                                                                                       |
| Modify | `apps/desktop/src/renderer/src/features/thread/speech-bubble.tsx`                | Format resolved label via `formatSpeakerTextLabel` + `"speakers.numbered"`, update `areEqual`, mount `SpeakerLabelPopover`                                                                                                                                 |
| Modify | `apps/desktop/src/renderer/src/features/thread/speech-bubble.test.tsx`           | Test `Me`/`Them` single-speaker, `THEM · Speaker 1`/`THEM · Ana`, memo re-render on rename                                                                                                                                                                 |
| Modify | `apps/desktop/src/renderer/src/features/thread/thread-view.tsx`                  | Pass `speakers` into `projectThread`, forward `onRenameSpeaker` and `speakerSuggestions`                                                                                                                                                                   |
| Modify | `apps/desktop/src/renderer/src/features/thread/thread-transcript.ts`             | Add optional `numbered?: (n: number) => string` (default `(n) => \`Speaker ${n}\``) to `TranscriptLabels`and optional 4th param`speakers?: SessionSpeakers \| null`to`threadToText(events, locale, labels, speakers?)`, rendering `formatSpeakerTextLabel` |
| Modify | `apps/desktop/src/renderer/src/features/panel/thread-tab.tsx`                    | Forward `speakers`, `onRenameSpeaker`, `speakerSuggestions` to `<ThreadView>`                                                                                                                                                                              |
| Modify | `apps/desktop/src/renderer/src/features/panel/thread-tab.test.tsx`               | Assert `speakers` prop renders named speaker through `<ThreadView>`                                                                                                                                                                                        |
| Modify | `apps/desktop/src/renderer/src/features/panel/panel.tsx`                         | Accept optional `profileSlug?: string; meetingSlug?: string \| null` on `PanelProps`; call `useSessionSpeakers` and pass down to `ThreadTab`                                                                                                               |
| Modify | `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.tsx`         | Pass `profileSlug={currentSession?.profileSlug}` and `meetingSlug={null}` to `<Panel>` (`CurrentSession` carries `profileSlug` on HEAD, not `meetingSlug`)                                                                                                 |
| Modify | `apps/desktop/src/renderer/src/features/history/call-record.tsx`                 | Accept optional `sessionId?: string` on `TranscriptSection`; load read-only `speakers` via `useSessionSpeakers(sessionId ?? null)` and pass to `<ThreadView>` + `threadToText`                                                                             |
| Modify | `apps/desktop/src/renderer/src/features/history/call-page.tsx`                   | Pass `sessionId={call.sessionId}` to `<TranscriptSection>` (`:186`)                                                                                                                                                                                        |

### Contracts, interfaces and options

```ts
// use-session-speakers.ts
export function useSessionSpeakers(
  sessionId: string | null,
  context?: { profileSlug?: string; meetingSlug?: string | null },
): {
  speakers: SessionSpeakers;
  suggestions: string[];
  rename: (voiceId: VoiceId, name: string | null) => Promise<void>;
  patch: (change: SessionSpeakersPatchBody) => Promise<void>;
};

// speaker-label-popover.tsx
export interface SpeakerLabelPopoverProps {
  voiceId: VoiceId;
  currentName: string | null;
  suggestions: readonly string[];
  onSave: (voiceId: VoiceId, name: string | null) => Promise<void> | void;
  onClose: () => void;
}
```

Exact visual rules:

- **Speaker dot palette (6 deterministic slots, `colorIndex % 6`):** `["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#fb7185", "#fb923c"]` (defined as CSS variables `--speaker-dot-0`..`--speaker-dot-5` in `speaker-label-popover.module.css` / `row-meta.module.css` so dark/light themes stay crisp).
- **Label formatting in `SpeechBubble`:**
  - Single unnamed voice (`customName === null && speakerNumber === null`): renders plain localized `t("thread.speakerMe")` or `t("thread.speakerThem")` with no channel prefix or dot (100% identical to HEAD!).
  - Named or multi-voice (`customName !== null || speakerNumber !== null`): renders `channelPrefix` (`t("thread.speakerMe")` / `t("thread.speakerThem")`, CSS uppercase) + literal `" · "` + `formatSpeakerTextLabel(resolved, { me: t("thread.speakerMe"), them: t("thread.speakerThem"), numbered: (n) => t("speakers.numbered", { number: n }) })` + 6 px dot.
- **Suggestion pill click:** immediately calls `onSave(voiceId, suggestion)` and closes popover. Empty input + Save/Enter calls `onSave(voiceId, null)` and closes. Max input length `60`.
- **Read-only equivalence:** When `onRenameSpeaker` is omitted (`call-record.tsx` and `<ThreadView events={...} />`), `RowMeta` renders the exact existing non-button `<span>` markup.

### Edge cases

| Case                                                                    | Expected behavior                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `speakers.json` missing during live Ask, Recap input, or close          | `readSessionSpeakers` / `readSessionSpeakersAtDir` returns `emptySessionSpeakers()`; zero errors                                                                                                                                                                                                                                             |
| User renames `them:1` -> `"Ana"` live                                   | `SpeechBubble` `areEqual` compares `row.voiceId`, `resolvedSpeaker?.customName`, `resolvedSpeaker?.speakerNumber`, `resolvedSpeaker?.colorIndex`, `Boolean(onRenameSpeaker)`, and (when `speakerSuggestions` changes) uses a ref or `suggestionsKey` only inside the open popover so closed bubbles never re-render when suggestions refresh |
| `thread-view.equivalence.test.tsx` & `thread-view.performance.test.tsx` | Pass untouched when `speakers` and `onRenameSpeaker` are omitted                                                                                                                                                                                                                                                                             |
| Capture-hidden mode (ADR-0073, ADR-0080, ADR-0091)                      | Popover is `<div role="dialog" aria-label={t("speakers.renameTitle")}>`, zero `title` attributes, zero `cursor !important`                                                                                                                                                                                                                   |

### Existing code to reuse

- `apps/desktop/src/main/ipc/session-review.ipc.ts:87-92` (`readSessionReview`): mirror `.catch(() => null)` usage in `apps/desktop/src/main/call-recap/call-recap-input.ts:26`.
- `apps/desktop/src/renderer/src/features/replay/use-call-replay.ts:144-160` (`useSessionReview`): mirror hook structure for `useSessionSpeakers`.
- `apps/desktop/src/renderer/src/features/thread/speech-bubble.test.tsx:1-82` and `apps/desktop/src/renderer/src/features/thread/thread-view.performance.test.tsx:1-80`: preserve render-count invariants.

## Decisions

| Decision                                                   | Chosen                                                                                        | Rejected                                                         | Owner         | Status  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------- | ------- |
| Inline in-DOM popover on speaker label click in Live Panel | Works mid-call, stays capture-hidden (ADR-0073), feeds new name into the next Ask immediately | Waiting for Call Replay leaves Ask using `Speaker 1` all call    | user          | settled |
| Clicking a suggestion pill saves & closes in 1 click       | Fastest interaction during a live call                                                        | Filling input and requiring a second click slows down live usage | agent-default | settled |

## Execution units

### U1 — Wire `speakers.json` into `ask-session.ts`, `call-recap-input.ts`, and `session-manager.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/main/ai/ask-session.ts:140-150,330-350`, `apps/desktop/src/main/ai/ask-session.test.ts:1-80`, `apps/desktop/src/main/call-recap/call-recap-input.ts:1-51`, `apps/desktop/src/main/call-recap/call-recap-input.test.ts:1-60`, `apps/desktop/src/main/session/session-manager.ts:15-25,490-570`, `apps/desktop/src/main/session/session-manager.test.ts:1-80`
- **TDD first:** Add tests in `ask-session.test.ts`, `call-recap-input.test.ts`, and `session-manager.test.ts` asserting `speakers.json` (`them:1 -> "Ana"`) flows into Ask bounded transcript, `loadCallRecapInput`, `transcript.md`, and digest. Confirm failure.
- **Edit:** Read `speakers.json` via `readSessionSpeakersAtDir` (`ask-session.ts`) and `readSessionSpeakers` (`call-recap-input.ts`, `session-manager.ts`) and forward to `buildBoundedTranscript`, `CallRecapInput`, `closeSessionOnDisk`, and `runSessionDigest` (`loadSpeakers`). Update `call-recap-input.test.ts:45-59` `.toEqual` expectations to include `speakers`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/main/ai/ask-session.test.ts src/main/call-recap/call-recap-input.test.ts src/main/session/session-manager.test.ts` → exit `0`.
- **Stop & escalate if:** `ask-session.ts` `deps.getSessionDir` is removed or returns a non-directory path.

### U2 — Build `useSessionSpeakers`, `SpeakerLabelPopover`, and update `RowMeta`/`SpeechBubble`/`ThreadView`/`threadToText` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/renderer/src/features/thread/speech-bubble.tsx:1-82`, `apps/desktop/src/renderer/src/features/thread/row-meta.tsx:1-46`, `apps/desktop/src/renderer/src/features/thread/thread-view.tsx:99-145`, `apps/desktop/src/renderer/src/features/thread/thread-transcript.ts:1-63`, `packages/tokens/css/tokens.desktop.css:1-60`
- **TDD first:** Create `speaker-label-popover.test.tsx` and update `speech-bubble.test.tsx` for single-speaker compat, `THEM · Speaker 1` / `THEM · Ana`, suggestion click save, and memo stability. Confirm failure.
- **Edit:** Create `use-session-speakers.ts`, `speaker-label-popover.tsx` + `.module.css`; update `row-meta.tsx`, `speech-bubble.tsx`, `thread-view.tsx`, and `thread-transcript.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/renderer/src/features/thread/` → exit `0`.
- **Stop & escalate if:** `thread-view.performance.test.tsx` or `thread-view.equivalence.test.tsx` regresses.

### U3 — Wire `panel-surface.tsx`, `panel.tsx`, `thread-tab.tsx`, `call-page.tsx`, and `call-record.tsx` (`Haiku high` / `Hydrogen low`)

- **Read:** `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.tsx:30-82`, `apps/desktop/src/renderer/src/features/panel/panel.tsx:55-170`, `apps/desktop/src/renderer/src/features/panel/thread-tab.tsx:30-116`, `apps/desktop/src/renderer/src/features/panel/thread-tab.test.tsx:1-90`, `apps/desktop/src/renderer/src/features/history/call-page.tsx:170-200`, `apps/desktop/src/renderer/src/features/history/call-record.tsx:70-162`
- **TDD first:** Add test in `thread-tab.test.tsx` verifying `speakers` prop renders `"Ana"` via `ThreadView`. Confirm failure.
- **Edit:** Pass `profileSlug={currentSession?.profileSlug}` and `meetingSlug={null}` from `panel-surface.tsx` into `panel.tsx` (both optional on `PanelProps` so existing `panel.test.tsx` stays compatible), pass `sessionId={call.sessionId}` from `call-page.tsx` into `TranscriptSection` (`call-record.tsx`), call `useSessionSpeakers`, and forward props to `ThreadTab`/`ThreadView`/`threadToText`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/renderer/src/features/panel/ src/renderer/src/features/panel-surface/ src/renderer/src/features/history/history-page.test.tsx` → exit `0`.
- **Stop & escalate if:** `CurrentSession` in `useSession()` does not expose `profileSlug`.

## Acceptance criteria

- [ ] **AC1** Live Ask, Digest, `transcript.md`, clipboard copy (`threadToText`), and Call Recap input include resolved speaker names from `speakers.json`.
- [ ] **AC2** Live panel renders `Me`/`Them` on single-speaker channels and `THEM · Speaker 1` / `THEM · Ana` with color dot on multi-speaker or named channels, with separate bubbles per voice.
- [ ] **AC3** Clicking a speaker label opens an in-DOM rename popover with Thread/Profile suggestions; saving updates bubbles immediately without regressing `thread-view.performance.test.tsx` or `thread-view.equivalence.test.tsx`.
- [ ] **AC4** `bun run lint` exits `0` (zero native `title` or `cursor !important`).

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd packages/i18n run build
bun --cwd apps/desktop run check-types
bun --cwd apps/desktop exec vitest run src/main/ai/ask-session.test.ts src/main/call-recap/call-recap-input.test.ts src/main/session/session-manager.test.ts src/renderer/src/features/thread/ src/renderer/src/features/panel/ src/renderer/src/features/history/
bun run lint
```

- **Before fix:** `speech-bubble.test.tsx`, `ask-session.test.ts`, and `call-recap-input.test.ts` speaker-label tests fail.
- **After fix:** All five commands exit `0`; capture before/after screenshots via `cs-capture-evidence` (launch desktop via `bun --cwd apps/desktop run dev` on a seeded session with 2+ `them` voices).

## Risks & gotchas

- **No native `title` or `cursor !important`:** `bun run lint` fails CI on either; use `aria-label` and in-DOM UI only (ADR-0073, ADR-0080).
- **Memoization stability:** Memoize `rename`/`patch` via `useCallback` in `useSessionSpeakers` so `SpeechBubble.areEqual` keeps non-edited bubbles from re-rendering.

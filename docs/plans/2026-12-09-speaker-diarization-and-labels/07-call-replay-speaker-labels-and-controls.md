# 07 — Add Call Replay speaker labels, turn grouping, filters, rename/merge/reassign, and exports

| Field                  | Value                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `07`                                                                                                                                                      |
| **Priority**           | `P0`                                                                                                                                                      |
| **Wave**               | `Wave 3`                                                                                                                                                  |
| **Risk**               | 🟡 Medium                                                                                                                                                 |
| **Depends on**         | `02`, `03`, `04`                                                                                                                                          |
| **Blocks**             | `None`                                                                                                                                                    |
| **Surface / Evidence** | `Requires before+after capture via cs-capture-evidence (Call Replay transcript panel, Subtitles, Recap card)`                                             |
| **Workers**            | `Sonnet medium` (replay data/popovers/filters/tests) + `Haiku high` (SubtitleCard/RecapCard/CSS wiring) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/call-replay-speaker-labels`                                                                                                                         |

## Problem & evidence

Call Replay currently groups transcript turns, filters chips, renders subtitles, exports `.txt`/`.srt`/`.vtt`, and renders Recap `OwnerChip` solely by two tracks (`me` / `them`), giving no way to tell remote or multi-mic speakers apart or edit speaker labels after a call.

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/src/renderer/src/features/replay/replay-transcript.ts:18-61,156-207,366-398` (`ReplaySegment`, `ReplayTurn`, `segmentsFromEvents`, `turnsOf`, `toTxt`, `toSrt`, `toVtt`): segments carry only `track: CallAudioTrack`, turns group by `track`, and exports map only `labels.me` / `labels.them`.
- `apps/desktop/src/renderer/src/features/replay/transcript-panel.tsx:25,78-102,139-181,342-351,499-520` (`TranscriptFilter`, `itemsOf`, `TranscriptPanel`, `TranscriptList`, `TranscriptRow`): `itemsOf` inserts headers only when `segment.track !== lastTrack`; filter chips are fixed to `all/me/them/flagged`; row actions have only Play, Mark wrong, and Edit text.
- `apps/desktop/src/renderer/src/features/replay/use-call-replay.ts:144-160` (`useSessionReview`): loads `review.json` with no companion hook for `speakers.json`.
- `apps/desktop/src/renderer/src/features/replay/subtitle-card.tsx:6-39` (`SubtitleCard`): renders only `Me` / `Them`.
- `apps/desktop/src/renderer/src/features/replay/recap-card.tsx:308-315` (`OwnerChip`): renders only `"me"` / `"them"` text with no `ownerLabel`.
- `apps/desktop/src/renderer/src/features/replay/replay-page.tsx:170-178,409-426,616-640`: wires `segmentsFromEvents`, `onExport`, `SubtitleCard`, and `TranscriptPanel` without `speakers`.

**Concrete failure:** Reviewing a 5-person call in Call Replay merges all five remote voices into monolithic `THEM` blocks and offers no rename, merge, segment reassignment, speaker filter, or named transcript export.

## Objective & scope

**Goal:** Integrate `speakers.json` end-to-end in Call Replay so turns group by `(track, voiceId)`, users can rename, merge (with undo), reassign single segments, filter by speaker, trigger "Re-detect speakers…", view speaker names in Subtitles and Recap owner chips, and export named `.txt`/`.srt`/`.vtt` files.

**In scope:**

- Extend `ReplaySegment` (`voiceId`, `speakerLabel`, `speakerColorIndex`, `isSpeakerOverridden`) and `ReplayTurn` (`voiceId`, `speakerLabel`, `speakerColorIndex`) in `replay-transcript.ts`, resolved via `@invisible-assistant/overlay-core/speakers` (`resolveSessionSpeakers`, `formatSpeakerTextLabel`).
- Group turns in `turnsOf` and `itemsOf` by `(track, voiceId)`; update `toTxt`, `toSrt`, `toVtt` to use each segment's resolved `speakerLabel`.
- Add `useReplaySpeakers(sessionId, profileSlug, meetingSlug)` in `use-call-replay.ts` calling `window.api.sessionSpeakers` and `window.api.diarization.redetect` (both declared in `DesktopApi` by Issue `04`).
- Create in-DOM `SpeakerPopover` (`speaker-popover.tsx` + `.module.css`) anchored via React portal / positioned overlay outside virtualized row flow: turn-header Rename (with Thread/Profile suggestions) + Merge (hidden when channel has only 1 voice), and per-segment Reassign (`speakers.reassignAction` + `speakers.newSpeaker`).
- Render per-speaker filter pills alongside `All / Me / Them / Flagged` whenever **at least one channel has `> 1` distinct voice**; render inline `speakers.refining` badge when `speakers.refinement.status === "running"`, and `speakers.redetectAction` in-DOM menu when `hasAudio`.
- Update `SubtitleCard` to display `segment.speakerLabel` (keeping `track` tint), and `RecapCard` `OwnerChip` to show `item.ownerLabel` when present.

**Out of scope:**

- Live panel UI (`features/thread/`, `features/panel/`) — owned by Issue `06`.
- Backend offline diarization handler (`diarization:redetect`) — owned by Issue `10` (this issue catches invoke rejection when handler is not yet registered and shows `speakers.redetectFailed` toast cleanly).

## Solution design

### Files to touch

| Action | Path                                                                       | Responsibility                                                                                                                                                                  |
| ------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modify | `apps/desktop/src/renderer/src/features/replay/use-call-replay.ts`         | Add `useReplaySpeakers` hook (`speakers`, `suggestions`, `rename`, `override`, `merge`, `unmerge`, `redetect`)                                                                  |
| Create | `apps/desktop/src/renderer/src/features/replay/speaker-popover.tsx`        | In-DOM rename/merge popover (turn header) and reassign picker (row hover action)                                                                                                |
| Create | `apps/desktop/src/renderer/src/features/replay/speaker-popover.module.css` | Theme-token styles (`--popover`, `--border`, `--foreground`, 6-slot dot colors); no `cursor !important`                                                                         |
| Modify | `apps/desktop/src/renderer/src/features/replay/replay-transcript.ts`       | Add `speakers?`/`copy?` to `segmentsFromEvents`, resolve `voiceId`/`speakerLabel`/`speakerColorIndex`, group `turnsOf` by `(track, voiceId)`, export per-segment `speakerLabel` |
| Modify | `apps/desktop/src/renderer/src/features/replay/replay-transcript.test.ts`  | Update `seg()` helper and test multi-speaker turn grouping, overrides, merges, and named `.txt`/`.srt`/`.vtt` exports (including VTT `<`/`>` escaping)                          |
| Modify | `apps/desktop/src/renderer/src/features/replay/part-timeline.test.ts`      | Update `segment()` test helper (`:39-51`) with default `voiceId`, `speakerLabel`, `speakerColorIndex`, `isSpeakerOverridden` fields                                             |
| Modify | `apps/desktop/src/renderer/src/features/replay/transcript-panel.tsx`       | Update `itemsOf` turn key, add speaker filter pills, turn-header popover trigger, row "Change speaker" action, refining badge, re-detect menu                                   |
| Modify | `apps/desktop/src/renderer/src/features/replay/replay-page.tsx`            | Wire `useReplaySpeakers`, pass `speakers` to `segmentsFromEvents`, `TranscriptPanel`, `SubtitleCard`, exports, and toast confirmations (including `"Undo merge"` action)        |
| Modify | `apps/desktop/src/renderer/src/features/replay/replay-page.test.tsx`       | Test rename propagation, merge + undo toast, segment reassignment, speaker filter, and named export                                                                             |
| Modify | `apps/desktop/src/renderer/src/features/replay/subtitle-card.tsx`          | Render active segment's `speakerLabel` while keeping `track` color styling                                                                                                      |
| Modify | `apps/desktop/src/renderer/src/features/replay/recap-card.tsx`             | Pass `ownerLabel` into `OwnerChip` and render `ownerLabel ?? defaultTrackLabel`                                                                                                 |
| Modify | `apps/desktop/src/renderer/src/features/replay/recap-card.test.tsx`        | Test `OwnerChip` with and without `ownerLabel`                                                                                                                                  |
| Modify | `apps/desktop/src/renderer/src/features/replay/replay.module.css`          | Styles for speaker dot, speaker filter pills, refining badge, and turn-header button                                                                                            |

### Contracts, interfaces and options

```ts
// Exact contracts from Issues 01/02/03/04:
// resolveSessionSpeakers(events, speakers) -> { voicesByChannel: { me: VoiceId[]; them: VoiceId[] }, byVoiceId: ReadonlyMap<VoiceId, ResolvedVoice>, voiceOf(event): ResolvedVoice }
// ResolvedVoice = { voiceId: VoiceId; channel: "me"|"them"; customName: string|null; speakerNumber: number|null; colorIndex: number }
// formatSpeakerTextLabel(voice, copy?) -> string (default copy: { me: "Me", them: "Them", numbered: (n) => `Speaker ${n}` })
// window.api.sessionSpeakers: { get(sessionId): Promise<SessionSpeakers>; patch(SessionSpeakersPatch): Promise<SessionSpeakers>; suggestions({ profileSlug, meetingSlug? }): Promise<string[]>; onChanged(cb: (sessionId: string) => void): () => void }
// SessionSpeakersPatch = { sessionId: string } & ({ op: "rename"; voiceId: VoiceId; name: string | null } | { op: "override"; key: string; voiceId: VoiceId | null } | { op: "merge"; from: VoiceId; into: VoiceId } | { op: "unmerge"; voiceId: VoiceId })
// window.api.diarization.redetect({ sessionId, numSpeakersHint?: { me?: number | null; them?: number | null } }): Promise<{ started: boolean }>
// RecapOpenItem / RecapActionItem (Issue 03): optional `ownerLabel?: string`
// SessionSummary (`call` in replay-page.tsx): read `call.profileSlug` and optional `call.meetingSlug ?? null`.

// replay-transcript.ts additions on ReplaySegment & ReplayTurn:
voiceId: VoiceId;
speakerLabel: string;
speakerColorIndex: number; // resolved.colorIndex % 6 (6-slot dot-only hex palette in replay.module.css: #38bdf8, #a78bfa, #34d399, #fbbf24, #fb7185, #fb923c; turn header text keeps --replay-me / --replay-them channel colors)
isSpeakerOverridden: boolean; // Boolean(speakers?.overrides[key])

export function segmentsFromEvents(
  events: readonly SessionEvent[],
  startedAt: number,
  review: SessionReview,
  speakers?: SessionSpeakers | null,
  copy?: { me: string; them: string; numbered: (n: number) => string },
): ReplaySegment[];
```

Exact interaction, accessibility & i18n rules (all 26 keys under `"speakers"` from Issue `02`: `numbered`, `renameTitle`, `renamePlaceholder`, `renameSave`, `renameClear`, `suggestionsHeading`, `mergeHeading`, `mergeAction`, `undoMerge`, `reassignAction`, `newSpeaker`, `filterAll`, `refining`, `redetectAction`, `redetectAuto`, `redetectCount`, `redetectRunning`, `redetectDone`, `redetectFailed`, `toastRenamed`, `toastMerged`, `toastReassigned`):

- **Turn-header button accessible name (avoids collision with `replay-page.test.tsx:667,685,763` filter-chip queries `name: /^Me/` / `/^Them/`):** set `aria-label={`${t("speakers.renameTitle")}: ${turn.speakerLabel}`}` on the turn-header `<button>`.
- **Ask marker `answerFollowed` (`replay-page.tsx:605-606`):** render `answerFollowed.speakerLabel` instead of `labels[answerFollowed.track]`.
- **Speaker filter bar:** Visible when `voicesByChannel.me.length > 1 || voicesByChannel.them.length > 1`. Renders one pill per canonical `voiceId` below `All / Me / Them / Flagged` (`TranscriptFilter = "all" | "me" | "them" | "flagged" | VoiceId`).
- **`"+ New speaker"` (`speakers.newSpeaker`):** Computes `maxIndex` across all `VoiceId`s on `segment.track` present in `segments`, `Object.keys(speakers.labels)`, `Object.values(speakers.overrides)`, and `Object.values(speakers.refined)`; allocates `${segment.track}:${maxIndex + 1}` and calls `override(segment.key, nextVoiceId)`.
- **Merge section:** Shown inside turn-header `SpeakerPopover` only when `voicesByChannel[track].length > 1`. Clicking merges `from -> into`, closes popover, and shows toast (`speakers.toastMerged`, `{ name }`) with inline button (`speakers.undoMerge`) calling `unmerge(from)`.
- **Re-detect menu (`speakers.redetectAction`):** Placed on the right side of `panelHead` next to the Review toggle (only when `hasAudio`); choices `speakers.redetectAuto` (`numSpeakersHint: { them: null }`) and `2..8` (`speakers.redetectCount`, `{ count }`, `numSpeakersHint: { them: count }`). Toast `speakers.redetectRunning` if `{ started: true }`, `speakers.redetectFailed` if `{ started: false }` or invoke rejects. Track previous `speakers.refinement.status` in a `useRef` in `replay-page.tsx`: transition `"running" -> "complete"` fires `speakers.redetectDone` toast, `"running" -> "failed"` fires `speakers.redetectFailed`.
- **`RecapCard` `OwnerChip` (`recap-card.tsx:236,248`):** Render `<OwnerChip>` whenever `point.owner || point.ownerLabel` (defaulting track tint to `"them"` when `point.owner` is absent and `point.ownerLabel` is set).
- **Test mocking (`replay-page.test.tsx`):** Use `installFakeApi({ sessionSpeakers?: Partial<DesktopApi["sessionSpeakers"]>, diarization?: Partial<DesktopApi["diarization"]> })` method overrides provided by Issue `04` (never edit `fake-api.ts` in this issue).
- **VTT escaping & popover in jsdom:** `toVtt` escapes `speakerLabel` with existing `escapeVtt(label)`; `SpeakerPopover` anchors with fixed coordinates from `getBoundingClientRect()` (clamping to viewport >= 8 px so jsdom zero-rects still render cleanly).

### Edge cases

| Case                                                         | Expected behavior                                                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1:1 call (1 voice on `me`, 1 voice on `them`)                | Per-speaker filter row stays hidden; Merge section hidden; turn headers still open Rename popover                                                 |
| Call has no saved audio (`hasAudio === false`)               | `"Re-detect speakers…"` is hidden; rename, merge, reassign, filters, and named transcript exports all still work                                  |
| Active speaker filter points to a `VoiceId` just merged away | Filter automatically resets to `"all"`                                                                                                            |
| Multi-part call (`part-1`, `part-2`)                         | `remapSegments` in `part-timeline.ts` spreads `...segment`, preserving `voiceId`, `speakerLabel`, `speakerColorIndex`, `isSpeakerOverridden`      |
| `toTxt` / `toSrt` / `toVtt` on multi-speaker call            | Uses `segment.speakerLabel` (fallback `labels[segment.track]` if empty)                                                                           |
| `SubtitleCard` props                                         | Reads `segment.speakerLabel` (fallback `track === "me" ? t("replay.speakerMe") : t("replay.speakerThem")`) and keeps `data-track={segment.track}` |

### Existing code to reuse

- `apps/desktop/src/renderer/src/features/replay/transcript-panel.tsx:538-590` (`InlineEditor`): follow same Enter/Escape focus-return handling.
- `apps/desktop/src/renderer/src/features/replay/recap-card.tsx:379-455` (`VersionPicker`): mirror in-DOM dropdown pattern (ADR-0073) for `"Re-detect speakers…"`.
- `apps/desktop/src/renderer/src/features/replay/replay-page.test.tsx:1-120`: reuse existing replay test harness and `window.api` stubs.

## Decisions

| Decision                                                                   | Chosen                                                                     | Rejected                                                             | Owner         | Status  |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------- | ------- |
| Inline turn-header + row-action popovers (no full-screen speaker modal)    | Fastest 1-click flow while listening at the playhead; matches Edit text UX | Separate modal breaks listening context                              | agent-default | settled |
| Show per-speaker filter row only when at least one channel has `> 1` voice | Zero clutter on 1:1 calls while keeping `All/Me/Them/Flagged` intact       | Showing redundant speaker pills on 1:1 calls crowds the 400 px panel | agent-default | settled |

## Execution units

### U1 — Update `replay-transcript.ts` and `use-call-replay.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/renderer/src/features/replay/replay-transcript.ts:18-65,155-215,350-415`, `apps/desktop/src/renderer/src/features/replay/replay-transcript.test.ts:1-80`, `apps/desktop/src/renderer/src/features/replay/part-timeline.ts:1-120`, `apps/desktop/src/renderer/src/features/replay/use-call-replay.ts:135-185`
- **TDD first:** Add failing tests in `replay-transcript.test.ts` for two `them` voices in separate turns, `overrides`/`merges` resolution, and named `.txt`/`.srt`/`.vtt` exports. Confirm failure.
- **Edit:** Update `replay-transcript.ts` and add `useReplaySpeakers` in `use-call-replay.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/renderer/src/features/replay/replay-transcript.test.ts src/renderer/src/features/replay/part-timeline.test.ts` → exit `0`.
- **Stop & escalate if:** `part-timeline.ts` strips extra fields from `ReplaySegment` instead of spreading `...segment`.

### U2 — Build `SpeakerPopover` and wire `TranscriptPanel` + `ReplayPage` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/renderer/src/features/replay/transcript-panel.tsx:1-215,335-365,490-535`, `apps/desktop/src/renderer/src/features/replay/replay-page.tsx:160-210,395-450,590-666`, `apps/desktop/src/renderer/src/features/replay/replay-page.test.tsx:1-120`, `apps/desktop/src/renderer/src/features/replay/replay.module.css:1-80`
- **TDD first:** Add failing tests in `replay-page.test.tsx` for renaming a speaker, merging with undo toast, reassigning a segment (`+ New speaker`), and filtering by speaker. Confirm failure.
- **Edit:** Create `speaker-popover.tsx` + `.module.css` (anchored via fixed/portal overlay so virtualized row height stays constant); update `transcript-panel.tsx`, `replay-page.tsx`, and `replay.module.css`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/renderer/src/features/replay/replay-page.test.tsx` → exit `0`.
- **Stop & escalate if:** Any popover uses native `<select>`, `title`, or `cursor !important` (ADR-0073 / ADR-0080).

### U3 — Update `SubtitleCard` and `RecapCard` `OwnerChip` (`Haiku high` / `Hydrogen low`)

- **Read:** `apps/desktop/src/renderer/src/features/replay/subtitle-card.tsx:1-39`, `apps/desktop/src/renderer/src/features/replay/recap-card.tsx:220-325`, `apps/desktop/src/renderer/src/features/replay/recap-card.test.tsx:1-80`
- **TDD first:** Add test in `recap-card.test.tsx` asserting `OwnerChip` renders `Ana` when `ownerLabel: "Ana"` and keeps `Me`/`Them` fallback. Confirm failure.
- **Edit:** Update `subtitle-card.tsx` and `recap-card.tsx`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/renderer/src/features/replay/` → exit `0`.
- **Stop & escalate if:** `RecapOpenItem` / `RecapActionItem` from Issue `03` does not expose `ownerLabel`.

## Acceptance criteria

- [ ] **AC1** Call Replay splits consecutive segments of different `voiceId`s into distinct turn headers and renders resolved names/numbers with channel tint and speaker dot.
- [ ] **AC2** Users can rename a speaker (with Thread/Profile suggestions), merge two speakers on the same channel (with Undo toast), and reassign a single segment (including `+ New speaker`), all via in-DOM controls.
- [ ] **AC3** Per-speaker filter pills appear when at least one channel has `> 1` voice, filter the panel without changing audio lanes, and reset to `All` if the filtered voice is merged away.
- [ ] **AC4** Subtitles, Recap `OwnerChip`, and `.txt`/`.srt`/`.vtt` exports all reflect resolved speaker names.
- [ ] **AC5** `bun run lint` exits `0` (zero native `title` or `cursor !important`).

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd packages/i18n run build
bun --cwd apps/desktop run check-types
bun --cwd apps/desktop exec vitest run src/renderer/src/features/replay/
bun run lint
```

- **Before fix:** `replay-transcript.test.ts` multi-speaker tests and `recap-card.test.tsx` `ownerLabel` tests fail.
- **After fix:** All five commands exit `0`; capture before/after screenshots of Call Replay via `cs-capture-evidence`.

## Risks & gotchas

- **Virtualized row heights (`TranscriptList`):** Keep turn headers single-line and anchor `SpeakerPopover` in a fixed/portal layer so virtualizer scroll math never jumps.
- **Live session export guard:** Preserve `call-audio:save-export`'s active-session refusal when updating export handlers in `replay-page.tsx`.

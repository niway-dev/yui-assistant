# Solo sessions and the Script tab — design

> **Status:** draft (design PR), Refs NIW2-551. Nothing below is on `main`: no session kind, no
> Script tab, no solo prompt exists yet. Owner answers recorded 2026-10-29 (see §7).
>
> **Script tab (PR 1):** implemented on `feat/desktop-script-tab`, not verified live. **Superseded
> (2026-10-29)** for what the tab reads: it now shows app-wide scripts the model never reads, not
> the profile's notes; see [App-wide scripts](2026-10-29-app-wide-scripts-design.md) and
> [ADR 0090](../adr/0090-app-wide-markdown-scripts-kept-out-of-the-model.md). **Solo kind (PR 2):** implemented on `feat/desktop-solo-sessions`, not verified live.

## Summary (one minute)

Yui today assumes two voices: the person (microphone, "Me") and the other side (system audio,
"Them"). The owner also works alone: recording videos from a script, rehearsing, thinking aloud
until an idea lands. In those moments there is no "other person" for Assist to answer, and the
text the person wants in front of them lives in the profile's reference notes with no way to read
it during a session. This design adds two things. A **Script tab** in the panel reads the
profile's reference notes one at a time, in large type, with a rail row that opens it, in every
session; it ships first because it needs no new data and no new mode. A **solo session kind**,
chosen on Home beside Start, captures the microphone only, drops every "Them" surface, and
retargets the existing Assist button and shortcut at the person's own last question or thought.
Solo is a property of the session, never of the profile: any profile runs solo, none is
duplicated. The product charter's "a memory assistant, not a teleprompter" is amplified, not
reversed: Yui holds the person's own script and thinks with them, and still never speaks unasked.

| #   | Decision                                                                                                                                                                                                                                                 | Why                                                                                                                                                           | ADR                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1   | A session has a **kind**: `call` (everything that exists today) or `solo`. It is frozen in `SessionSettings.kind` inside `session.json`; absent means `call`                                                                                             | `SessionSettings` is stored opaque and validated on read, so an optional field needs no migration; every stored session keeps meaning what it meant           | 0088 (new)              |
| 2   | A solo session captures the **microphone only**: `audioMode` is forced to `microphone` at `session:start`, the system channel is never opened, and the rail shows no CALL meter and no "Them" wording                                                    | "There is no Them" has to be true at the capture, not only in copy; the mechanism (`audioModeWantsChannel`) already exists                                    | 0088 (new)              |
| 3   | Solo is a **session property, not a profile**. Any profile runs solo; profiles gain no field and are not duplicated                                                                                                                                      | ADR-0048: a profile is reusable help; the way a session is held is a launch choice, as "Visible in screen share" is (ADR-0066)                                | 0088 (new); reuses 0048 |
| 4   | In a solo session **Assist keeps its button and shortcut** but sends `SOLO_ASSIST_INSTRUCTION` (the person's own last question or thought) and the system prompt carries a solo note; in a call nothing changes                                          | The bounded transcript already sends the person's `me:` lines with the last three turns as focus; only the question slot points at "the other person" by text | 0088 (new)              |
| 5   | The panel's primary action reads **"Help me"** in a solo session, "Assist me" in a call                                                                                                                                                                  | Same action, honest label: there is nobody to assist against                                                                                                  | 0088 (new)              |
| 6   | Home gets a secondary **"Start solo"** entry beside Start, through the same `requestStart` path (same profile picker, same readiness gate, same visible-in-share confirmation)                                                                           | One more way to start, not a new screen; Quick call keeps its meaning                                                                                         | 0088 (new)              |
| 7   | The charter line "a memory assistant, not a teleprompter" stays; ADR-0088 amplifies it: in solo, Yui is a reading surface for the person's own text and a thinking partner, never a generator of lines to read unasked (N3 holds)                        | The owner does not want "only a teleprompter"; they want Yui to hold their script while they work alone                                                       | 0088 (new)              |
| 8   | The **Script tab** reads the profile's reference notes (`context/*.md`) one at a time: a note picker, the note rendered as markdown in reading type, manual scroll, a three-step size control. No new document, no session copy, no editing in the panel | The text already lives where the owner writes it before a session; notes already reach the model as profile material, so nothing changes in prompts           | 0089 (new)              |
| 9   | The Script tab exists in **every session kind**, with a rail row like Checklist (expanded and slim) that opens the panel on it through `panel:show-tab`                                                                                                  | Reading your own notes during a call is as useful as reading them alone, and it lets the tab ship before the mode                                             | 0089 (new)              |
| 10  | The composer stays available on the Script tab                                                                                                                                                                                                           | The point of solo is to press Help me while reading; only Checklist swaps the composer for its own input                                                      | —                       |
| 11  | Delivery in two PRs: **PR 1** the Script tab, **PR 2** the solo kind. One tracker sub-issue each                                                                                                                                                         | The owner wants the reading surface first; the kind touches launch, capture and prompts and deserves its own review                                           | —                       |

### Open questions

1. **The word.** Code and disk say `solo`. The owner accepted "Solo" for the UI without liking it.
   Candidates for review: "Just me" (pairs with the rail's ME/CALL labels and "Mic only"),
   "Solo yo" in Spanish. Decide on the design PR; the code name does not move.
2. **Screen permission for solo.** Home's start gate requires the Screen & System Audio Recording
   permission for every start, including `microphone` audio mode. A solo session still takes
   screenshots (Analyze screen, Capture), so this round keeps the gate as is. Relaxing it for
   people who never want screenshots is a later decision.
3. **History.** Should a solo session show a chip in History and in the Home "Continue" button?
   Default for PR 2: the History row shows "Solo" next to the profile name; nothing else changes.
4. **Size persistence.** The reading size is local state of the panel window (default medium). If
   the owner resets it every session, it becomes a settings field with a sanitize line.

### Out of scope

Voice-following scroll and auto-scroll (v2, see §8). Editing notes from the panel. A per-session
script document. Loading a link or pasted context for Yui to research (next spec). Memory across
solo sessions (threads, ADR-0048, not built). Proactive answers (N3). A new global shortcut
(ADR-0049). Suppressing other voices the microphone happens to hear: solo never opens the system
channel, but a voice in the room is transcribed as Me; the design says so instead of pretending
otherwise. Switching kind mid-session.

### Failures this must protect against

- A solo session that opens the system channel, or a stored solo session read back as `both`.
- A call session that receives the solo instruction, or a solo session that receives the
  "other person" one.
- A `session.json` written before this design read as anything but `call`.
- The Script tab drawing an OS-native popup for its note picker (ADR-0073): the picker is in-DOM.
- The Script tab showing nothing when the profile has notes, or claiming "no notes" while a
  read is still in flight.
- The rail's Script row opening the panel on the wrong tab, or not highlighting while it shows.
- i18n parity: every new key exists in `en.json` and `es.json`.
- A solo session's Home entry skipping the "Visible in screen share" confirmation (ADR-0066).

### Acceptance criteria

PR 1 — the Script tab:

- [ ] `PANEL_TABS` contains `script`; `isPanelTab("script")` is true; `panel:show-tab` with
      `script` selects it (unit tests in `shared/types` and `main/ipc/panel.ipc.test.ts`).
- [ ] With a profile that holds notes, the tab lists them by filename, shows the first note's
      content rendered as markdown in the reading layout, and picking another note swaps the
      content (renderer test).
- [ ] With no notes, the tab shows an empty state that names where notes are added (the
      profile's Reference material) and never shows it while the read is pending (renderer test).
- [ ] The size control steps through three sizes and the content's size changes with it
      (renderer test).
- [ ] The expanded and slim rails have a Script row that opens the panel on the Script tab and
      is highlighted while that tab shows, mirroring Checklist (renderer tests on `Widget` and
      `WidgetSurface`).
- [ ] The composer is rendered on the Script tab (renderer test on `Panel`).
- [ ] The note picker and the size control are in-DOM; `bun run lint` (which runs
      `check-no-native-title.ts`) passes and no `<select>` is introduced.
- [ ] `packages/i18n` parity test passes with the new keys in `en.json` and `es.json`.
- [ ] `desktop/flow/panel.mdx` and `desktop/flow/live-session.mdx` describe the tab and the row;
      ADR-0089's Status line says it is implemented and whether it was verified live.
- [ ] `bun run verify:desktop` exits 0.

PR 2 — the solo kind:

- [ ] `SessionSettings.kind?: SessionKind` with `SESSION_KINDS = ["call", "solo"]`;
      `isSessionSettings` accepts an absent kind, `call` and `solo`, and rejects any other value;
      `readSessionSettings` of a fixture written before this field returns kind `call` (unit
      tests in `shared/types/session.test.ts`).
- [ ] `session:start` with kind `solo` stores `audioMode: "microphone"` whatever the draft
      carried, and the broadcast `CurrentSession.settings` says so (unit tests in
      `main/ipc/session.ipc.test.ts` and `main/session/session-manager.test.ts`).
- [ ] Home shows "Start solo" beside Start; it goes through `requestStart`, so the visible-in-share
      dialog opens when that mode is on, and it starts with kind `solo` (renderer test on
      `HomePage`).
- [ ] In a solo session the rail shows the ME meter only, the mute card drops its "The call is
      still transcribed" sentence, and the "Screenshots from" row stays (renderer test on
      `Widget`).
- [ ] `runAsk` for `assist-me` sends `SOLO_ASSIST_INSTRUCTION` in a solo session and
      `ASSIST_ME_INSTRUCTION` in a call; `composeInstructions` appends the solo note only for
      kind `solo` (unit tests in `main/ai/ask-session.test.ts` and
      `overlay-core/src/core-instructions.test.ts`).
- [ ] The panel's primary action reads "Help me" in a solo session and "Assist me" in a call;
      its accessible description says whose words it answers (renderer test on `AskPanel`).
- [ ] The History row of a solo session shows "Solo" (renderer test), unless open question 3
      decides otherwise.
- [ ] `desktop/flow/home.mdx`, `live-session.mdx`, `panel.mdx` and
      `desktop/settings-and-memory.mdx` (the prompt) describe the kind; ADR-0088's Status line
      says it is implemented and whether it was verified live; `docs/execution-plan.md` carries
      the dated note from this design PR.
- [ ] `bun run verify:desktop` exits 0.

---

## 1. Vocabulary

| Word         | Meaning                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------- |
| Session kind | `call` or `solo`. How the session is held: who speaks, which audio is captured, whom Assist answers |
| Solo session | A session of kind `solo`: the person alone, microphone only, every transcript line is theirs        |
| Script       | The text the person reads during a session: the profile's reference notes, read one at a time       |
| Help me      | The solo label of the Assist action: answer my own last question or thought                         |

"Solo" is the code and disk word. The UI word is open question 1.

## 2. The session kind

### 2.1 Type and storage

`apps/desktop/src/shared/types/session.ts`:

```ts
export const SESSION_KINDS = ["call", "solo"] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];

export interface SessionSettings {
  // …existing fields…
  /** How the session is held. Absent on sessions stored before it existed = "call". */
  kind?: SessionKind;
}
```

`isSessionSettings` accepts an absent, `call` or `solo` kind and rejects anything else.
`recordableSessionSettings` writes it; `readSessionSettings` returns `call` when absent. The
field rides in `session.json` with the rest of the frozen settings (`SessionManager.startSession`
→ `createSession`); `SessionMetadata.settings` stays opaque. No new file, no new IPC channel: the
kind travels inside the `settings` argument `session:start` already takes and inside the
`CurrentSession` every window already receives on `session:changed`.

### 2.2 Launch

Home (`features/home/home-page.tsx`): a secondary button "Start solo" beside the primary Start,
same width rules as the "Continue" suggestion. It calls `requestStart` with `{ kind: "solo" }`, so
the "This call will be visible in screen share" dialog (ADR-0066) applies unchanged, and then
`useSession().start(slug, { ...draft.settings, kind: "solo", captureDisplayId })`. Quick call
plus solo is allowed (the reserved quick-call profile, kind solo). ⌘⏎ stays bound to the primary
Start.

Main (`main/ipc/session.ipc.ts`): when `settings.kind === "solo"`, main stores
`audioMode: "microphone"` regardless of the draft's value, before the existing refusals run. The
start gate (`startBlockedKey`) is unchanged this round (open question 2).

Continuing a call (ADR-0083) keeps the stored kind; a solo session continues solo.

### 2.3 What changes in a solo session

| Surface                      | Call (today)                                 | Solo                                                        |
| ---------------------------- | -------------------------------------------- | ----------------------------------------------------------- |
| Capture                      | Per `audioMode`                              | Microphone only; the system stream is never requested       |
| Rail audio section           | "ME + CALL", two meters                      | "ME", one meter; the mute card's second sentence is dropped |
| Rail status labels           | "Call audio disconnected" can appear         | Cannot appear (no wanted system channel)                    |
| Rail "Screenshots from" row  | Present                                      | Present (screenshots still work)                            |
| Panel Assist button          | "Assist me"                                  | "Help me"                                                   |
| Assist instruction           | `ASSIST_ME_INSTRUCTION` ("the other person") | `SOLO_ASSIST_INSTRUCTION` (my own last question or thought) |
| System prompt                | Core + profile instructions                  | Core + solo note + profile instructions                     |
| Thread speech bubbles        | "Me" / "Them"                                | "Me" only (nothing to change: no `them` event is produced)  |
| Engine status line           | May say "Call audio is silent"               | Cannot (not a wanted channel)                               |
| History row                  | Profile name                                 | Profile name + "Solo" (open question 3)                     |
| Source policy, cutoff, recap | Unchanged                                    | Unchanged                                                   |

Everything in the right column follows from `settings.kind` and the forced `audioMode`; the
renderer reads both from `CurrentSession`.

## 3. Prompting in a solo session

`packages/overlay-core/src/core-instructions.ts` gains two strings and one input field.

`SOLO_ASSIST_INSTRUCTION` (draft; English, like the others):

```
Help me think right now. I am the only person speaking: the conversation is me
thinking aloud, rehearsing, or dictating. Find the most recent question I
asked myself or the point I was reaching for; the last three turns are the
immediate focus, earlier turns are background. Answer it directly. If I was
rehearsing or reading, give me the next line or the fix, not a review. If there
is no open question, state in one line what I am working through and give one
useful next step. Never invent a question I did not raise.
```

`SOLO_SESSION_NOTE`, appended by `composeInstructions` when `input.sessionKind === "solo"`,
after the core text and before the profile instructions:

```
## Session
The person is alone: nobody else is on this call. Every line of the
conversation is theirs. Where these instructions mention "the other person",
read "the person"; their own words are the request.
```

`composeInstructions` takes `sessionKind: SessionKind` (default `call`, so every existing caller
and test keeps its output byte for byte). `runAsk` (`main/ai/ask-session.ts`) reads the kind from
the current session's settings and picks the assist instruction at the one place the question
slot is filled (`actionQuestion(...)`). Source policy, the bounded transcript, the cutoff, Explain
and Recap do not change: the person's `me:` lines already reach the model with the last three
turns under the `--- most recent ---` marker, which is exactly what the solo instruction points
at.

N8 holds: the solo note depends on a frozen session setting, not on the conversation, so the
stable prefix stays cacheable across asks.

## 4. The Script tab

### 4.1 Data

The tab reads the current session's profile through `window.api.profiles.get(slug)`, which the
panel window already has (`ProfileEditorSnapshotDto.notes: ProfileNoteDto[]`, each with
`filename`, `content`, `revision`). It reads on mount and again on `session:changed`. The profile
editor is locked while a session runs (`profiles:is-locked`), so the notes cannot change from the
app during a session; a hand edit on disk shows on the next session. No new IPC channel, no new
store, no new file.

Notes already reach the model as profile material under the existing source policy
(`runAsk` reads them for `ask` in context mode and `assist-me`), so reading one in the panel adds
nothing to what the model sees and removes nothing.

### 4.2 Layout

`features/script/script-tab.tsx` (`ScriptTab`), body of the new `script` tab in
`features/panel/panel.tsx` (`PANEL_TABS` gains `"script"` after `checklist`; `TAB_LABEL_KEY`
`panel.script`; `TAB_ICON` a lucide `ScrollText`; badge: the note count).

Top to bottom:

1. **Header row:** the note picker (an in-DOM listbox trigger showing the current filename and
   "n of m"; `ui/listbox.tsx` or `ui/select.tsx`, never a native `<select>`), and the size
   control: one button cycling S → M → L (accessible name "Text size: medium"), default M.
2. **The reading pane:** the note rendered with the same markdown renderer the ask bubble uses,
   in reading type: M is 18 px / 1.6 line height, S 15 px, L 22 px, measure capped around 68
   characters, generous top and bottom padding so the last line can sit mid-pane. Manual scroll
   only; the pane remembers its scroll position per note while the panel lives.
3. **Footer:** the composer, as on the Thread and Ask Yui tabs.

States: loading ("Loading notes…", shown until `profiles.get` resolves, never the empty state
first); empty ("No notes in this profile." / "Add reference material in the profile before the
session, and read it here."); one or more notes (the picker, first note selected); the profile
disappeared mid-session (`null` from `profiles.get`: "This profile is no longer on disk.").

### 4.3 The rail

`features/widget/widget.tsx`: a **Script row** under the Checklist row in the expanded rail
("Script", the note count or "No notes", a chevron) and a slim-rail button (icon and count, or
"—"), both calling `panel.showTab("script")` through the same wiring as `onShowChecklist`
(`widget-surface.tsx`), highlighted while `panel:tab-changed` reports `script`. The count comes
from a `use-rail-script.ts` hook over the same `profiles.get` read.

### 4.4 Shortcuts

None new (ADR-0049). The tab is reached from the rail row, the panel header, or by pressing the
panel toggle and clicking the tab.

## 5. Delivery

| PR  | Branch                       | Contents                                                                                                         | Depends on                 |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1   | `feat/desktop-script-tab`    | `script` tab, `ScriptTab`, rail row, i18n keys, flow docs, ADR-0089 status                                       | —                          |
| 2   | `feat/desktop-solo-sessions` | `SessionKind`, forced microphone, Home "Start solo", rail and panel differences, solo prompt, History chip, docs | PR 1 (label and tab exist) |

Each PR follows the Feature playbook: the approved spec is the first commit on the branch
(ADR-0010), one verifiable unit per criterion, proof rows in the PR body.

## 6. Platform notes

| Behaviour                        | Mechanism here                                                | Porting note                                         |
| -------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- |
| Microphone-only capture          | `audioMode: "microphone"`, `audioModeWantsChannel`            | Any platform; it is the simplest capture the app has |
| Reading the profile's notes live | `profiles.get` over the typed IPC contract                    | A file read; the notes are markdown on disk          |
| A frozen per-session kind        | A field inside `SessionSettings` in `session.json`            | Any store; keep "absent means call"                  |
| Assist retargeting               | A different instruction string chosen from the frozen setting | Pure; lives in `overlay-core`                        |

## 7. Sources and unverified claims

- Owner, 2026-10-29 (chat): a mode of ours, not "only a teleprompter"; no Them in that mode; the
  text is written before the session as notes and read one at a time; the same Assist button,
  relabelled; profiles are not duplicated; the system channel is off on purpose, with no claim
  about voices the microphone still hears.
- State of the art, read 2026-10-29, listings and developer pages only: Mac teleprompters that
  follow the voice on-device ([Mootch](https://apps.apple.com/app/mootch/id6759556214),
  [Tellie](https://peerlist.io/stevechazin/project/tellie-voicefollow-teleprompter-for-mac),
  [Cue](https://awesome.ecosyste.ms/projects/github.com%2Fmadebysan%2Fcue), open source and
  hidden from screen share by default). Think-aloud practice with an LLM
  ([Daryanto et al., 2025](https://arxiv.org/html/2507.14418v1)) separates help in the moment
  from review afterwards. No product was found that answers questions the person asks themself
  aloud from an invisible overlay. None of these claims was verified by running the software.
- Repository facts this design builds on were read on `origin/main` at `928fcd0f` (2026-10-29):
  `PANEL_TABS`, `SessionSettings`, `ASSIST_ME_INSTRUCTION`, `audioModeWantsChannel`,
  `profiles.get`, the checklist pattern, the start gate. The checkout the owner runs lags that
  commit; the plan re-reads these files before implementation.

## 8. Later, named so nobody re-designs it

- **Voice-following scroll.** The live `me` transcript and the note's text allow aligning the
  spoken words with the script and scrolling or highlighting the current line, as the Mac
  teleprompters above do on-device. It needs a positional model of the script (paragraphs,
  sentences), so it may bring back a structured script document; that is ADR-0089's reopen
  condition.
- **Research a link or pasted context.** A solo session where the person pastes a URL or a block
  of text and Yui fetches, reads and keeps it as session material. Touches the source policy
  (a new material kind), the answering registry (a fetch tool) and confidentiality (a fetch
  leaves the machine). Its own spec.
- **Memory across solo sessions.** Threads (ADR-0048) when they exist; nothing special for solo.

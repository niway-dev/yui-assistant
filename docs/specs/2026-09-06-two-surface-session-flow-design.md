# Two-surface session flow — design

> **Status (checked 2026-10-16):** Implemented in PRs #15-#19. The widget + panel pair was later replaced by the rail
> (`apps/desktop/src/main/windows/rail-controller.ts`), and the "The session surface" and
> "Shortcuts" sections were superseded by `2026-09-07-detached-panel-window-design.md`. Current
> description: `apps/documentation/src/content/docs/desktop/flow/live-session.mdx`, `apps/documentation/src/content/docs/desktop/flow/panel.mdx` and `apps/documentation/src/content/docs/desktop/flow/settings.mdx`.

> **Status: implemented** (proposed 2026-09-06, implemented 2026-09-07). Written from the
> product owner's screens and the flow he described: _base app → the call starts → widget +
> panel_. Builds on Plan 1 of Phase 11
> (`docs/specs/2026-09-04-live-transcription-pipeline-design.md`, PR #14), which made the
> pipeline work but left the interface as it was.
>
> Shipped as five stacked pull requests, in the order of the Delivery table below: **#15**
> (two protected windows and the lifecycle), **#17** (the base app: sidebar and Home),
> **#18** (the widget), **#19** (the panel and the two new shortcuts), and the removal and
> records pull request that follows #19. **#16** was a one-commit CI fix belonging with #15.
> The plan is `docs/superpowers/plans/2026-09-06-two-surface-session-flow.md`; what was and
> was not verified — including the two acceptance steps for content protection that still
> self-skip on the development machine, and the sizing gap when the widget is expanded with
> the panel open — is recorded in the [archived "Phase 11 — Two-surface session
> flow" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--two-surface-session-flow). The non-goals below are still non-goals: none of them was built.

## Problem

The app has one window. It is the protected overlay from Phase 2 — frameless, transparent,
always on top, invisible to screen capture — and it holds everything: the Overlay tab with
the live thread and a capture card, plus Profiles, History and Settings. During a call the
person is looking at a settings-style window with tabs, and before the call the two primary
buttons on screen are "Start session" and "Start capture", which look alike and are not
alike: "Start capture" opens the devices, moves the meters and transcribes nothing, because
without a session there is nowhere to send a segment. The owner's verdict after trying it:
_"lo que tenemos ahora no se entiende nada"_.

Two facts from the codebase shape the fix:

- `packages/overlay-core`'s thread rendering, the VAD, the transcription service and the
  Ask cutoff protocol all work and are tested. The problem is the shell around them, not the
  pipeline.
- The window machinery the widget needs already exists in `src/main/overlay/` — content
  protection, click-through, always-on-top, keyboard moves, persisted bounds. It is
  currently spent on the wrong content.

## Goal

Two surfaces, one flow:

```text
base app ──(Start a session)──▶ widget + panel ──(Stop)──▶ base app
```

- **The base app** is where the call is configured: a sidebar with Home, Profiles,
  History, Settings and Shortcuts. Home is _Start a session_: this session's settings and
  one button. Nothing is captured or written until it is pressed.
- **The session surface** is what floats over the call: a **widget** (collapsed bar or
  expanded card) with the session controls, and a **panel** that is always attached to it,
  with three tabs — Answers, Thread, Checklist — and a composer to ask.

Every window of this app is invisible to screen capture, always. That is not a per-window
choice.

## Non-goals

Named so nobody builds them by accident in this plan:

- The Answers and Checklist tabs' contents. The tabs exist and switch; only Thread is live.
  Their bodies are the next plan.
- The richer History the screens show — sessions grouped into threads, tags, search, "Start
  the next one in this thread", "Feed the digest into a profile". History keeps what it does
  today, inside the new sidebar.
- Cloud transcription ("Cloud, your keys", "Gemini Live · streaming") and local reasoning.
  They render, disabled and labelled, exactly as today's Settings already label them.
- Choosing a spoken language. Plan 1 always sends `language=auto`; the select shows "Detect
  automatically" and nothing else selectable, per the transcription design's Plan 3 note.
- A profile's "files" as a first-class concept. The widget's profile line shows what a
  profile actually holds today: context documents and checklist items.
- Restyling anything that already renders correctly. The screens set the structure; the
  existing design tokens stay.

## Architecture

### Two windows, both protected

| Window      | Content                                                | Chrome                                                               | Owns                                                                                                       |
| ----------- | ------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Main**    | Sidebar + Home, Profiles, History, Settings, Shortcuts | Standard title bar, resizable, normal window level                   | Its own persisted bounds; content protection on                                                            |
| **Session** | Widget + panel                                         | Frameless, transparent, no shadow, always on top, click-through-able | Everything `src/main/overlay/` provides today: protection, click-through, keyboard moves, persisted bounds |

The **session window is the existing overlay window**, repurposed. It keeps its module,
its state store and its tests; what changes is the renderer content it loads and when it is
shown. The **main window is new** and deliberately plain: it needs protection and nothing
else from the overlay machinery.

Content protection is applied to both windows through the same
`content-protection-gate.ts` decision, so the dev-only "capture visible" control build
behaves identically on both.

### One renderer bundle, two surfaces

Both windows load the same renderer. The URL carries a `surface` query parameter —
`main` or `session` — and `app.tsx` renders one of two roots:

```text
<App surface="main">     → <Sidebar/> + the page for the selected nav item
<App surface="session">  → <Widget/> + <Panel/>
```

Shared between them: the preload and `DesktopApi`, `SettingsProvider`, `SessionProvider`,
i18n, the design tokens, the test harness (`renderWithProviders` gains a `surface`
option). Nothing about the process boundary changes: the renderer still never touches
Node, and every call still goes through `IPC_CHANNELS`.

A second HTML entry was considered and rejected: it doubles build configuration to gain
nothing, and it would split the test setup.

### Window lifecycle

| Trigger                                  | Main window                         | Session window                                           |
| ---------------------------------------- | ----------------------------------- | -------------------------------------------------------- |
| App launch                               | shown (or onboarding)               | created hidden                                           |
| **Start a session** (Home)               | hides                               | shows, widget collapsed, panel visible on the Thread tab |
| Session close (Stop, or `session:close`) | shows                               | hides                                                    |
| App quit                                 | —                                   | the coordinated quit from Plan 1 is unchanged            |
| "Show the base app" shortcut, in session | shows, without stealing the session | stays                                                    |

`session:start` and `session:close` already exist as IPC; the main process gains a small
`window-router.ts` that subscribes to the session lifecycle (the same `onStarted` /
`onClosing` hooks Plan 1 added to `session.ipc.ts`) and shows or hides the two windows. The
renderer never decides which window is visible.

Onboarding runs in the main window exactly as today.

### Shortcuts

The existing global shortcuts keep their names and rebindings. Their target changes by
state:

| Action                               | No session                        | In session                   |
| ------------------------------------ | --------------------------------- | ---------------------------- |
| `toggleVisibility`                   | main window                       | session window               |
| `moveOverlay*`, `toggleClickThrough` | no-op                             | session window               |
| `captureScreenshot`                  | no-op (needs a session, as today) | capture, exactly as today    |
| `previousAnswer` / `nextAnswer`      | no-op                             | the panel's thread, as today |

Two new actions, both rebindable like the others: `togglePanel` (shown in the widget as
"Hide the panel", default `⌘⇧\` — this section first said `⌘\`, which `toggleVisibility` has held
since Phase 3, and two actions cannot share one accelerator) shows or hides the panel inside the
session window;
`showBaseApp` brings the main window forward during a session without ending it, which is
also what the widget's profile chevron does.

## The base app

### Sidebar

Home · Profiles · History · Settings · Shortcuts, with the count badges the screens show
where the data exists today (profiles count, sessions count). The footer shows the
permission summary that Settings already computes ("Mic and screen granted") and the
version line the Overlay tab shows today.

Profiles, History and Settings are the existing pages, moved under the sidebar unchanged.
**Shortcuts** is the existing shortcuts section of Settings promoted to its own page. The
Overlay tab is gone.

### Home — "Start a session."

Eyebrow, title and the sentence from the screen: _"Nothing is captured or written to disk
until you press start. These are this session's settings — change them here and they hold
for this call only."_ Then, in order:

| Row               | Control                                | Backed by                                                              | State                                                                                   |
| ----------------- | -------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Runs on           | segmented: This Mac · Cloud, your keys | `transcriptionMode` (`local-whisper` / `gemini-live`)                  | This Mac selectable; Cloud rendered, disabled, "not built yet"                          |
| Profile           | select + summary line                  | `window.api.profiles`                                                  | real; summary shows context documents and checklist items                               |
| Transcript model  | select                                 | `transcriptionMode`                                                    | Local Whisper selectable; Gemini Live · streaming disabled, "not built yet"             |
| Answer model      | select                                 | `reasoningMode` + the Gemini model the reasoning settings already hold | real for Gemini; local reasoning disabled, "not built yet"                              |
| Capture: Audio    | segmented: Microphone · System · Both  | `audioMode`                                                            | real                                                                                    |
| Capture: Screen   | select of displays                     | `captureDisplayId` + `window.api.capture` display list                 | real                                                                                    |
| Capture: Language | select                                 | none yet                                                               | "Detect automatically" only; other entries absent, not disabled — nothing to choose yet |
| Start             | primary button                         | `session:start` with this session's settings                           | disabled until a profile is chosen; reads "Preparing…" while the engine starts          |

**Per-session settings versus defaults.** The capture section is titled _"Capture, from your
defaults"_ with a _"Change defaults"_ link to Settings. The values shown are seeded from
`AppSettings` and edited in place **without writing them back**: a session carries its own
copy. `session:start` therefore grows one argument, a `SessionSettings` object (`audioMode`,
`captureDisplayId`, `transcriptionMode`, `reasoningMode`), which `SessionManager` stores in
`session.json` and the capture engine and transcription service read instead of the global
settings for the session's lifetime. Existing sessions without the field fall back to the
globals, so nothing stored breaks.

The capture meters do not live here. Home shows the permission summary only; the meters
belong to the widget, where the person is looking during the call.

## The session surface

> **Superseded** by `2026-09-07-detached-panel-window-design.md`. Running this showed the
> widget and the panel want different parts of the screen, which one window cannot give
> them, so they became two. The widget's own two states below are unchanged; what changed is
> that the panel is its own window, the widget's Ask button is gone, and nothing hides the
> widget any more. The "Shortcuts" section below is superseded by the same document.

One window, two regions, always together: the widget on top, the panel beneath it. Hiding
the panel leaves the widget alone; expanding the widget pushes the panel down. The window's
own size follows the state; the person never resizes the widget, and resizes the panel by its
corner grip, which the window remembers.

### Widget — collapsed

A single bar: drag handle · pause · stop · recording dot + elapsed time · **Ask** · capture
· panel toggle · divider · expand chevron. Every control is one click; none opens a menu.

### Widget — expanded

The same bar's first row (drag handle · **Pause** with its label · stop · collapse chevron),
then:

- **Profile**: the session's profile name, a summary line ("_n_ documents · _m_ items"), and
  a chevron that opens that profile in the main window without ending the session.
- **Status**: the recording dot, the elapsed time, and the channel mode ("Both channels",
  "Microphone", "System").
- **Levels**: two bars, `ME` and `CALL`, fed by the capture engine's existing meter values.
  This is where the Phase 4 meters move to.
- **Display**: the screen being captured, read from the session's settings.
- **Ask** and **Capture**, the same actions as the bar.
- **Hide the panel**, with its shortcut.

The two states are the same component with a `collapsed` boolean; the window is resized to
fit whichever is shown.

### Pause and Stop

- **Pause** stops the capture engine and the timer, keeps the session and the engine run
  open, and shows the widget as paused; the panel stays. Pressing it again restarts capture
  into the same session. Segments already queued keep transcribing. Nothing new is captured
  while paused.
- **Stop** closes the session: capture stops, the transcription run is invalidated, the
  durable close and the digest run as today, the session window hides and the main window
  returns. The pending-work warning Plan 1 added to the Close button ("N processing", "will
  be discarded") moves onto Stop.

### Panel

Header: drag handle · **Answers** (count) · **Thread** · **Checklist** (done/total) ·
collapse. Body: the selected tab. Footer: the composer — _"Ask about the call, your notes,
or the screen"_, **Capture**, **Ask** — which is the existing `AskPanel` re-homed, with the
Ask cutoff and the "recent speech is still processing" choices from Plan 1 intact.

- **Thread** is the existing `ThreadView` with its speech bubbles, answer bubbles and
  checklist notices, plus one addition the screen shows: a "_time_ · session started" divider
  at the top. The engine status line from Plan 1 ("Preparing transcription…", "Listening",
  "N segments processing", "Speech in progress") sits at the top of this tab, because a
  person who wonders whether it is working looks here.
- **Answers** and **Checklist** switch to an empty body that says the tab is coming. They
  exist so the panel's shape is final and the next plan fills them without moving anything.

### Sizing

The session window has three widths and heights to remember: widget collapsed, widget
expanded, and the panel's user-chosen size. `overlay-window-state.ts` grows from one bounds
record to a small state object; the existing keyboard moves keep working on the window as a
whole.

## What is reused and what is removed

**Reused unchanged:** `ThreadView` and every bubble, `AskPanel`, `useTranscriptionState`,
`SessionProvider`, the capture engine, every main-process module from Plan 1, the overlay
window module and its store, the shortcut registry.

**Moved:** `SessionControls`' start logic into Home; its close logic into the widget's Stop;
the level meters into the widget; the shortcuts section into its own page; the engine status
line into the Thread tab.

**Removed:** `ShellPage` (the Overlay tab), `CapturePanel` and its standalone Start/Stop,
`LiveThreadPanel` as a page, the `capture.managedBySession` copy, and the tab bar in
`app.tsx`. Their tests go with them; what they covered is covered again at the new seams.

## Data flow

```text
Home ──session:start(profileSlug, sessionSettings)──▶ SessionManager
                                                         │ onStarted
                                                         ▼
                                     window-router: main.hide(); session.show()
                                     TranscriptionService.start(sessionId)      (Plan 1)
                                                         │
session window mounts ──getCurrent()──▶ SessionProvider ─┘
   widget ──captureEngine.start({ ...sessionSettings, session })──▶ segments over IPC (Plan 1)
   panel/Thread ◀──thread:event-appended── (Plan 1)
   widget Stop ──session:close──▶ SessionManager ──onClosing──▶ window-router: session.hide(); main.show()
```

The capture engine starts from the **session window**, not from Home: the window that
owns the streams is the one that stays alive for the call. Home only starts the session;
the widget mounts, reads the current session and its settings, and starts capture. This
keeps the Plan 1 invariant that the engine is a singleton inside one renderer process — the
session window's.

## Error handling

| Situation                                     | Behaviour                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Runtime missing when Start is pressed         | The session opens as today; the widget's status shows the engine error and the Thread tab shows the setup instructions    |
| No profile selected                           | Start is disabled with the reason inline                                                                                  |
| Permission missing                            | The sidebar footer says which; Start stays enabled — the session opens and the widget shows the capture error per channel |
| Session window closed by the OS               | Treated as Stop                                                                                                           |
| Main window closed by the OS during a session | The session continues; the main window is recreated on the next "show" request or at session end                          |

## Testing

- **Main:** `window-router.test.ts` with a fake `BrowserWindow` pair — show/hide on start,
  close, the "show base app" shortcut, and OS-initiated closes; `session-manager` gains the
  `sessionSettings` round trip; the shortcut target table is a pure function with its own
  test.
- **Renderer:** `app.test.tsx` renders each surface from its parameter; `home.test.tsx`
  covers every row's enabled/disabled state and that Start sends the session's own settings,
  not the globals; `widget.test.tsx` covers both states, Pause/Stop, the profile chevron and
  the meters; `panel.test.tsx` covers tab switching and that Thread is the existing
  `ThreadView`; `capture-engine` gains the per-session settings input.
- **End to end:** `transcription-replay.spec.ts` is rewritten for the new flow (Start from
  Home, bubbles in the panel's Thread tab, Stop from the widget, no child left) and remains
  the proof that the pipeline still works through the new shell. The overlay-acceptance suite
  keeps proving protection and click-through on the session window; a new case proves the
  main window is content-protected too.

## Delivery — five stacked pull requests

Each opens when the previous is pushed, targeting its branch, so every diff can be run on
its own.

| #   | Pull request                                         | What can be tried                                                                                                            |
| --- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Two protected windows and the lifecycle between them | Start a session: the tabs window hides and an (empty) session window appears; Stop brings it back; both invisible to capture |
| 2   | The base app: sidebar and Home                       | Every Home row with its real or disabled state; Start with a profile; per-session settings not written to defaults           |
| 3   | The widget                                           | Both states, Pause, Stop, timer, meters, capture, the profile chevron                                                        |
| 4   | The panel                                            | Three tabs, Thread live with the divider and status line, the composer asking with the cutoff                                |
| 5   | Removal and records                                  | The Overlay tab and capture card gone, i18n complete in both locales, records in the PR body                                 |

## What would reopen this design

- A second session window (two calls at once) — the singleton capture engine assumption
  falls.
- A decision to run the base app and the session surface in one window after all — the
  router and the second `BrowserWindow` go away and the surface parameter becomes a mode.
- Cloud transcription landing — "Runs on" becomes a real choice and the per-session
  settings object gains provider fields.

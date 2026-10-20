# Test ledger, shard 4 (31 files, 427 declarations, 7,533 lines)

Marks: R retain, F fix, C consolidate, E migrate to e2e, D delete. `it.each` counts as one declaration.
Nothing was executed; all judgments come from reading assertions and the code under test. "(u)" = uncertain.
`installFakeApi` / `renderWithProviders` = renderer tests run against a hand-written fake of `window.api`, not main.

## apps/desktop/src/main/windows

### rail-placement.test.ts (34)

| test / describe                                                                     | decls | mark | evidence                                                                                                                               |
| ----------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| resolveRailBounds (flush edges, second display origin, height caps, minimum height) | 7     | R    | Pure geometry; credible failure is a rail hanging off the work area or under the Dock.                                                 |
| nearestSide, pickDisplay, snapRail, resolveActiveDisplay                            | 11    | R    | Pure functions; multi-display and unplugged-display fallbacks are exactly what unit level does well.                                   |
| per-display memory (remember, placementFor, sanitizeRailMemory x2)                  | 4     | R    | Storage-format sanitising of hand-edited data (security/storage bar).                                                                  |
| isProgrammaticMove                                                                  | 4     | R    | Drag-vs-programmatic discrimination with grace window; time-based, hard to hit in e2e.                                                 |
| popoverBounds (left/right, lift, clamp, narrow screen, second display)              | 7     | R    | Pure geometry.                                                                                                                         |
| popoverBounds "pins the popover's size to the design's"                             | 1     | D    | Copied constants: `POPOVER_WIDTH == 316`, `POPOVER_GAP == 10`. The bounds tests already use 316 and 10, so a change trips them anyway. |

### rail-popover-controller.test.ts (31)

| test / describe                                                                                                                                             | decls | mark | evidence                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| opening (create once, protection at creation, capture-visible override, state before show, reveal fallback timer, anchor conversion, reposition, gone rail) | 8     | R    | Lifecycle state machine with fake timers. Content protection ordering is a security contract. Fake is a thin host stub, not a re-implementation.                                                      |
| "is focusable: shown, not shown inactive"                                                                                                                   | 1     | F    | Asserts only `shows===1` and `isOpen`; `PopoverHost` has no inactive-show method, so it cannot fail for the stated reason. Should assert no `showInactive` call (extend the fake host) or be dropped. |
| display menu state built from displays                                                                                                                      | 1     | R    | Maps Electron displays to DTO, including "Display N" fallback naming.                                                                                                                                 |
| updating (2)                                                                                                                                                | 2     | R    | Ignore-stale-update rules.                                                                                                                                                                            |
| closing (9, including focus hand-back per reason, blur self-echo, rail move/resize, close-before-reveal)                                                    | 9     | R    | Observable ordering and focus rules.                                                                                                                                                                  |
| the click that closed it (3)                                                                                                                                | 3     | R    | Reopen guard with an injected clock. This race is not reproducible in e2e.                                                                                                                            |
| selecting (2), reporting a height (2)                                                                                                                       | 4     | R    | Contracts on relayed selection and nonsense heights.                                                                                                                                                  |
| Sound settings (2)                                                                                                                                          | 2     | R    | Platform gate (darwin only). Two tiny tests, could be one table.                                                                                                                                      |

### session-window-layout.test.ts (9)

| test                                                                             | decls | mark | evidence                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| slim / expanded size; measured heights (expanded, slim, no cap, floor, rounding) | 7     | R    | Pure sizing function.                                                                                                                                                |
| "never reports a resizable window, whatever the state"                           | 1     | C    | Already asserted by `resizable:false` in the first two `toEqual`s. Merge into them.                                                                                  |
| "floor is no larger than the narrowest rail"                                     | 1     | D    | Copied constant: `SESSION_WINDOW_FLOOR.width toBe 60`. Reasoning is real but the assertion restates the constant. The floor-clamp test already guards the behaviour. |

### setup-window-bounds.test.ts (7)

| test                                              | decls | mark | evidence                                                                                                                                |
| ------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------- |
| setupWindowBounds (3) and the mode controller (4) | 7     | R    | Bounds math plus an enter/leave-setup state machine against a recording fake. Order of calls (min size, bounds, resizable) is asserted. |

### window-router.test.ts (21)

| test                                                             | decls | mark | evidence                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| start/session/linger/toggle/widgetOnly/presence/showPanel suites | 21    | R    | Real router logic with recording window fakes and fake timers (linger delay, restart-on-second-close). Window visibility is hard to read in Playwright. One test ("is optional: no presence hook") is trivial but harmless. |

## apps/desktop/src/renderer/src/app

### app.test.tsx (27)

| test / describe                                                                                                                   | decls | mark  | evidence                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------- | ----- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| capture-visibility banner (3)                                                                                                     | 3     | E     | Fake `overlay.setCaptureVisible` broadcast. E2E: toggle capture-visible, banner appears without remount.                                               |
| click-through banner: absent / present at first render / appears live                                                             | 3     | E     | Same.                                                                                                                                                  |
| click-through "never renders same text as capture banner"                                                                         | 1     | C     | `textContent` of two banners differ. Weak, fold into the banner scenario.                                                                              |
| onboarding gating (7)                                                                                                             | 7     | E     | Settings seeded `hasCompletedOnboarding`; skip/replay/cancel write settings through the fake. E2E: first launch, wizard, skip persists across restart. |
| account gate: welcome vs wizard vs Home (first run, signed out completed, signed in x2)                                           | 4     | E     | Routing by account + onboarding state.                                                                                                                 |
| account gate: "renders nothing while account still loading"                                                                       | 1     | R (u) | Deferred-promise guard against a flash of the sign-in screen. Cannot be timed in e2e.                                                                  |
| account gate: sign-in opens wizard / Home, window mode setup->app, sign-out lands on welcome, no Parakeet download before sign-in | 4     | E     | `state.mainWindowModes` can be read in e2e as window size.                                                                                             |
| account gate: `it.each` widget/panel/popover never gated                                                                          | 1     | E     |                                                                                                                                                        |
| App surface (widget / panel / main)                                                                                               | 3     | E     | Thin; covered by any e2e launch that opens the session rail.                                                                                           |

### error-boundary.test.tsx (4)

| test                                                                                              | decls | mark | evidence                                                                     |
| ------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------- |
| translated fallback shown; logs exactly once under StrictMode; err.stack includes component stack | 3     | R    | Real class component. The StrictMode double-invoke is a credible regression. |
| "renders children normally when nothing throws"                                                   | 1     | C    | Control case, merge into the fallback test.                                  |

### i18n-root.test.tsx (7)

| test                                                                                            | decls | mark | evidence                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| render-count guarantees of `useLocale` consumers, subscribe once, follows outside locale change | 7     | R    | Documents a real defect (bubble render count 1 -> 52). Note the second describe tests `I18nProvider` from the `@invisible-assistant/i18n` package, so it belongs beside the package. |

### platform-context.test.tsx (2)

| test                    | decls | mark | evidence                                                 |
| ----------------------- | ----- | ---- | -------------------------------------------------------- |
| returns seeded platform | 1     | D    | Tautological: value passed in equals value out.          |
| throws outside provider | 1     | D    | Change-detector on an error string, no product contract. |

## features/account

### account-settings.test.tsx (7)

| test                                                                                                                                                                  | decls | mark | evidence                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------- |
| draws nothing while signed out / waiting / device-code (each)                                                                                                         | 1     | E    | Component against fake account.                                                             |
| signed in shows who/plan/questions left; buttons open web pages; trial-used offers Cloud; sign-out asks first; follows account:changed; demo row only while simulated | 6     | E    | All pass through simulated account IPC. E2E: Settings > Account with the simulated account. |

### sign-in-panel.test.tsx (10)

| test                                                                                              | decls | mark | evidence                                                                     |
| ------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------- |
| idle; waiting-browser with countdown; device code with copy; broadcast journey; broadcast failure | 5     | E    | Account state machine lives in main, the panel is a view. E2E: demo sign-in. |
| offline / no-response / code-expired / cancelled-on-web                                           | 4     | C    | Four renders of "failure state -> copy + buttons". One table-driven case.    |
| "says so when a press cannot be sent"                                                             | 1     | R    | Rejected-IPC handling producing an alert.                                    |

### trial-end-dialog.test.tsx (5)

| test                                                                                        | decls | mark | evidence                                                                                             |
| ------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------- |
| shows when trial used; hidden otherwise; hidden during live call; Decide later; three exits | 5     | E    | Uses the test-only seam `resetTrialEndDialogForTests`. E2E: demo "use up the trial" then the dialog. |

### welcome-screen.test.tsx (10)

| test                                               | decls | mark  | evidence                                                                        |
| -------------------------------------------------- | ----- | ----- | ------------------------------------------------------------------------------- |
| intro copy and privacy claims                      | 1     | C (u) | Pure copy assertions. Keep the privacy sentence in the first-launch e2e.        |
| asks for setup window size                         | 1     | E     | Window size is observable.                                                      |
| "starts no download"                               | 1     | C     | Duplicate of the app.test gate test. Both rely on a 30 ms sleep for a negative. |
| idle starts sign-in                                | 1     | E     |                                                                                 |
| waiting / device code / offline renders            | 3     | C     | Duplicates of sign-in-panel cases, same component.                              |
| simulated: demo outcomes reachable                 | 1     | E     |                                                                                 |
| "offers only the sign-in outcomes"                 | 1     | C     | Button inventory; change-detector.                                              |
| against a real server shows neither badge nor demo | 1     | R     | Honesty contract on the `simulated` flag.                                       |

## features/ask

### ask-panel.test.tsx (31)

| test                                                                                                                                                                                                                     | decls | mark  | evidence                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| reports question + streaming answer upward; cancelRequestRef ends a hung ask; stops pending after refusal; about-the-call shortcut null question; keeps settled on done; partly answered it.each; save failed -> unsaved | 7     | E     | Fake `ask` stream. E2E: ask in a live session with a fake Gemini server, answer streams in the thread, cancel, error mid-stream, save failure. |
| asks using the session's profile, not first in list                                                                                                                                                                      | 1     | E     | Real regression; an e2e that asserts the request reached the fake Gemini with the session's profile context catches it.                        |
| analyze-screen shortcut; save-screenshot control; restore question on confidential refusal; resolvePendingRef; failed capture; no-session disabled; recap (3)                                                            | 10    | E     |                                                                                                                                                |
| sends a real cutoff with the ask                                                                                                                                                                                         | 1     | E (u) | Wiring regression; the real contract lives in main's broker. Needs an e2e that asks while mic fixture audio is queued.                         |
| input clears; context ask via button; general ask; Enter; Cmd+Enter; Cmd+Shift+Enter; primary-button label states; empty assist-me; Assist me with text; Analyze screen button; ignores shortcut with no session         | 11    | C     | A single table-driven composer matrix (input state + gesture -> action, mode, screenshot?, imageRef). They are 11 renders of the same mapping. |
| plain Enter "unaffected by the chord"                                                                                                                                                                                    | 1     | D     | Duplicate of "sends a context Ask with Enter" with different literal.                                                                          |
| about-the-call shortcut "reports a pending row with that action"                                                                                                                                                         | 1     | D     | Duplicate of the earlier about-the-call test.                                                                                                  |

### use-ask.test.ts (21)

| test                                                                                                                                                                                                                                               | decls | mark | evidence                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------- |
| ends in error when invoke rejects; stale askId ignored; cutoff requested before ask (order); cutoff broker rejects; cutoff only for assist-me/context; session disappears mid-stream; cancel before id; superseded run (2); nothing after terminal | 10    | R    | Race and ordering logic that e2e cannot drive deterministically. |
| accumulates deltas -> done; refused; error; tool-call; brokered cutoff; null cutoff; context-incomplete + resolvePending                                                                                                                           | 7     | E    | Hook through mocked IPC. E2E: ask scenario with fake Gemini.     |
| starts idle->streaming; fresh ask resets error; null question; session change while idle                                                                                                                                                           | 4     | C    | Fold into the race suite as state-transition table.              |

### use-recap.test.ts (6)

| test                                                                             | decls | mark | evidence                                 |
| -------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------- |
| cancelled is distinct from idle; alreadyRunning does not overwrite owner's state | 2     | R    | Specific regressions in state mapping.   |
| generate with cutoff; progress; failed; done                                     | 4     | E    | E2E: Recap with fake local/Gemini model. |

### base-app.test.tsx (7)

| test                                                                                                                          | decls | mark | evidence                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| sidebar pages + badges; Shortcuts; footer permissions/version x2; "Change in Settings"; History unassigned; "Add a key" focus | 7     | E    | Navigation shell. Patches `Element.prototype.scrollIntoView` globally. E2E: navigate every page with seeded profiles and sessions. |

## features/capture

### capture-engine.test.ts (52)

| test                                                                                                                                                                                                                                                                                                 | decls | mark | evidence                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| all: VAD segmentation, clock anchoring across channels, speaking state, health reports, flush/cutoff semantics, out-of-order acks, start/stop races, replay mode, input liveness (ended/muted/stalled/sleep-wake), gap reporting, device switching, retry/backoff, alias resolution, stall re-anchor | 52    | R    | Dependency-injected state machine over fake devices, taps and clock; precise timing, ordering and race behaviour that real audio devices make impossible to repeat in e2e. Many cite review findings. Flags: heartbeat test relies on real 10/45 ms timers (flake risk); the two replay tests overlap `e2e/transcription-replay.spec.ts` in intent but assert stamps that e2e cannot. |

### capture-state.test.ts (12)

| test                                                                                       | decls | mark | evidence                                                          |
| ------------------------------------------------------------------------------------------ | ----- | ---- | ----------------------------------------------------------------- |
| isPermissionRefusal (2), describeAcquisitionError (2), computeCaptureChannelState (6 of 7) | 10    | R    | Pure functions.                                                   |
| computeCaptureChannelState x1 "unavailable takes priority"                                 | 1     | R    |                                                                   |
| "never reports active for excluded channel; off != active-but-silent"                      | 1     | C    | Only asserts two values differ; implied by the other state cases. |

### level-bars.test.tsx (5)

| test                                   | decls | mark | evidence                                                                                                        |
| -------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------- |
| flat floor when not live; clamps level | 2     | R    | Pure function.                                                                                                  |
| "scales a fixed silhouette"            | 1     | D    | Copied constants `[8,14,11,13]`; change-detector on a visual shape. The clamp test keeps the 0 and 1 endpoints. |
| LevelBars component (2)                | 2     | C    | Render of aria-valuenow; fold into Meter-style table.                                                           |

### level-meter.test.ts (9)

| test                                       | decls | mark | evidence                   |
| ------------------------------------------ | ----- | ---- | -------------------------- |
| computeRmsLevel (6), computeMeterLevel (3) | 9     | R    | Pure math with edge cases. |

### meter.test.tsx (4)

| test                                                       | decls | mark  | evidence                                                                |
| ---------------------------------------------------------- | ----- | ----- | ----------------------------------------------------------------------- |
| active bar width; it.each status words; clamp to 100       | 3     | R (u) | Presentational but encodes an a11y/state distinction. Low value, cheap. |
| "never renders same content for off and active-but-silent" | 1     | C     | Same as the it.each state words.                                        |

### pcm-tap.test.ts (4)

| test                                                                                 | decls | mark | evidence                                                                          |
| ------------------------------------------------------------------------------------ | ----- | ---- | --------------------------------------------------------------------------------- |
| accumulates quanta + stereo downmix; empty input; context time of completing quantum | 3     | R    | Pure frame accumulator; context-time handoff is load-bearing for clock anchoring. |
| "shares one frame size with the engine"                                              | 1     | D    | Copied constant (`320`) plus the same formula the implementation uses.            |

### use-capture.test.tsx (6)

| test                                                       | decls | mark | evidence                                       |
| ---------------------------------------------------------- | ----- | ---- | ---------------------------------------------- |
| permission re-check on mount, on focus, stop on unmount    | 3     | R    | OS permission changes cannot be driven in e2e. |
| default microphone pinned / not plugged in / nothing saved | 3     | R    | Fallback logic, cheap.                         |

### use-mic-level.test.tsx (3)

| test                                                            | decls | mark | evidence                                                     |
| --------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------ |
| opens exact device and reports level; releases mic; unavailable | 3     | R    | getUserMedia contract and release (leak). Fake AudioContext. |

## features/checklist

### checklist-tab.test.tsx (9)

| test                                                   | decls | mark | evidence                                                                                    |
| ------------------------------------------------------ | ----- | ---- | ------------------------------------------------------------------------------------------- |
| count + progress; all-done line; empty state           | 3     | C    | Three renders of the same props -> text mapping. One table.                                 |
| keeps order; toggle on row click; keyboard Space/Enter | 3     | R    | Interaction contracts on the component.                                                     |
| "does not clip a long item"                            | 1     | D    | Asserts `textContent` includes the text; jsdom has no layout, so it cannot detect clipping. |
| AddReminder trims and clears; ignores empty            | 2     | R    | Input handling.                                                                             |

### use-session-checklist.test.tsx (6)

| test                                                                 | decls | mark | evidence                                                                      |
| -------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------- |
| seeds from get() and counts; follows the broadcast                   | 2     | E    | E2E: tick and add a reminder during a session, state in rail and panel agree. |
| ignores other session's broadcast; drops seed overtaken by broadcast | 2     | R    | Race logic.                                                                   |
| null with no session; back to null when session ends                 | 2     | C    | Merge into one transition test.                                               |

## features/history

### group-sessions.test.ts (3)

| test                                                  | decls | mark | evidence |
| ----------------------------------------------------- | ----- | ---- | -------- |
| grouping order and orphan calls; isShortCall boundary | 3     | R    | Pure.    |

### history-page.test.tsx (45)

| test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | decls | mark  | evidence                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| empty state; thread list + counts; open named call; first thread; unassigned list; hide short calls; assign checked; new thread via picker; remove; New thread; refresh on broadcast; delete (cancel / confirm / API error); copy transcript; rename; delete thread; calls render through ThreadView; summary apart from transcript; no-summary reason; retry inside summary; Generate summary; pending vs pending-with-error badges; lastError; bulk retry; Summarize again; Summarize missing; call page + back; asks under Answers; remove from thread (page) | 30    | E     | Whole feature goes IPC -> main stores -> renderer through the fake. E2E: seeded userData with sessions and meetings; assign, rename, delete, restart, still there. Digest retry flows need a fake Gemini that fails once, then succeeds.                        |
| bulk retry "does not stay busy when digests reported before the reply"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 1     | R     | Race.                                                                                                                                                                                                                                                           |
| "claims no memory anywhere except the footer"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 1     | R (u) | Regexes rendered text for "remember/memory". Product-honesty rule F8, but a grep of output; weak.                                                                                                                                                               |
| "never hides a call that is still open"; thread lists calls oldest first; retry button variants (lastError, Retry, in-flight nothing, no bulk, no lastError, no Summarize missing); "nothing was asked"; thread-copy tests (2); page "Add to thread"/delete-after-confirm                                                                                                                                                                                                                                                                                        | 13    | C     | Duplicates of `isShortCall`/`groupSessionsByMeeting`/`buildThreadDocument` unit tests and of the list-level assign/delete tests; the retry variants are one table of digest-state -> visible controls. Owners: group-sessions.test.ts, thread-document.test.ts. |

### thread-document.test.ts (4)

| test                                                                             | decls | mark | evidence                                         |
| -------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------ |
| oldest-first with placeholder; transcripts under summaries; transcripts left out | 3     | R    | Exact output format of a user-facing export.     |
| "does not contain a call it was not given"                                       | 1     | C    | Near tautology; the exact `toBe` tests cover it. |

## features/home

### home-page.test.tsx (26)

| test                                                                                                                                                                                                                                                                                                                               | decls | mark  | evidence                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| heading + Start; New; Start with Cmd+Enter; lists checklist/notes; Edit profile; quick call replaces panel; defaults + Settings link; confidential note; OpenAI key row; start with stored settings payload; Start blocked by permission; by missing model; failure reason shown; local model not installed; capture protection x2 | 16    | E     | E2E: home -> pick seeded profile -> Start -> rail appears; with denied permission or missing model Start disabled with reason. Assert `session.start` settings by reading the created session.json. |
| "refuses to start a draft with gemini-live"                                                                                                                                                                                                                                                                                        | 1     | R (u) | Owner decision guard; E2E could seed it, but cheap here.                                                                                                                                            |
| "Left open column absent"                                                                                                                                                                                                                                                                                                          | 1     | D     | Change-detector on absence of placeholder text.                                                                                                                                                     |
| explanation toggles (2); "says so when profile has neither"; "says nothing about key when stored"; screen-permission block; enabled-with-no-reason; engine records no model id; Gemini key note                                                                                                                                    | 8     | C     | Duplicates of the OpenAI-key, permission and start-settings cases; copy-through-catalog assertions.                                                                                                 |

## Summary

| mark             | declarations | approx. test lines              |
| ---------------- | ------------ | ------------------------------- |
| R retain         | 228          | 3,600                           |
| F fix            | 1            | 20                              |
| C consolidate    | 59           | 1,350                           |
| E migrate to e2e | 129          | 2,450                           |
| D delete         | 10           | 100                             |
| total            | 427          | ~7,500 (test bodies + fixtures) |

Line counts are rough (bodies plus a share of per-file fixtures). The largest R mass is `capture-engine.test.ts` (52 decls, 1,452 lines).

## Proposed e2e scenarios

1. **First launch to first call (welcome -> sign-in -> setup -> Home -> Start).** Absorbs app.test (gate and onboarding, 17), welcome-screen E rows, sign-in-panel E rows, account-settings, trial-end, base-app, home-page E rows.
   Assert: signed-out launch shows welcome at setup size; demo "Authorize" opens the wizard (first run) or Home (completed); skip persists after restart; Start is disabled with a reason when mic permission or the model is missing; Start creates a session and the rail window appears; sign-out from Settings returns to welcome; trial-used shows the dialog only after the call ends.
   Needs: seeded userData (settings, profiles), the simulated-account demo buttons exposed, a way to stub permission status and model-installed state (env flags or seeded files), a main-window size reader.
2. **Ask during a live call with a fake Gemini server.** Absorbs ask-panel E rows (20), use-ask E rows, use-recap E rows.
   Assert: replay fixture audio gives a transcript; typed Ask streams the answer into the thread; cancel mid-stream leaves a settled partial row; mid-stream provider error keeps text and restores the composer; confidential profile refuses and restores the typed question; save failure marks the row unsaved; Assist-me and Analyze-screen send the right action; Recap shows progress.
   Needs: fake Gemini HTTP server (configurable delays, errors, mid-stream drops) with a base-URL env override, `OVERLAY_REPLAY_WAV_*` fixtures, request log readable by the test.
3. **History: threads and calls round trip.** Absorbs history-page E rows (30).
   Assert: seeded sessions and meetings list; create thread; assign checked calls; remove; rename; delete call (with cancel) and thread; app restart shows the persisted result; deleting the active session is refused with its message; copy transcript/summary text matches disk.
   Needs: seeded `sessions/` and `meetings` on disk, clipboard read, restart helper.
4. **Digest failure and retry.** Absorbs history-page digest/retry E rows.
   Assert: failed digest shows the last error and "Generate summary"; retry succeeds against a Gemini fake that fails once; bulk retry counts and disables until all report; "Summarize missing" queues exactly the old calls.
   Needs: scenario 2's fake Gemini with a fail-once mode, seeded sessions with digest states.
5. **Privacy indicators and shortcuts.** Absorbs the app.test banner rows (6).
   Assert: toggling capture-visible and click-through shows distinct banners live; content protection flag matches banner; shortcut presses reach the right window.
   Needs: a debug IPC or menu hook to flip overlay flags and a way to read the window content-protection state.
6. **Session checklist.** Absorbs use-session-checklist E rows and part of home "what Yui will bring".
   Assert: profile checklist items show on Home; tick in rail and in panel stay in sync; added reminder appears in both; ends with session.
   Needs: seeded profile with checklist, a second window handle.

## Suspected defects and fragile tests

- No test is known to fail; none were run. No test appears to guard a live defect.
- rail-popover "is focusable ... not shown inactive" (F) cannot fail for its stated reason, so it gives false confidence about a focus requirement (Esc and arrow keys reaching the popover).
- Sleep-based negative assertions: app.test "starts no Parakeet download", welcome-screen "starts no download" (30 ms `setTimeout`, then assert nothing). They pass if the download starts later than 30 ms.
- capture-engine heartbeat test uses real timers (10 ms interval, 45 and 30 ms waits); possible flake on a loaded CI box.
- trial-end-dialog depends on a production export used only by tests, `resetTrialEndDialogForTests` (test-only seam).
- base-app mutates `Element.prototype.scrollIntoView` globally and history-page overwrites `window.api.session.delete`; both rely on `installFakeApi` resetting between tests (unverified).
- i18n-root.test.tsx tests `@invisible-assistant/i18n`'s `I18nProvider`, so it is misplaced from the desktop app.

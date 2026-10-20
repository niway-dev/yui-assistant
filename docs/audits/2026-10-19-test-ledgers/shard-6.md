# Ledger 6 (shard6: 61 files, 555 test declarations; each it.each counts as 1)

Marks: R retain, F fix, C consolidate, E migrate to e2e, D delete. 'uncertain' = marked R when unsure. Lines are approximate (assertion bodies, excluding shared preamble).

### `apps/desktop/src/renderer/src/features/widget-surface/use-window-layout.test.ts`

| test / describe                                                                                                  | decls | mark | ~lines | evidence                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| starts collapsed / explicit initial layout / reports every change                                                | 3     | E    | 25     | Hook-through-mocked-IPC (fake `sessionWindow.setLayout`). E2E: widget expand/collapse resizes the real OS window (assert BrowserWindow bounds via electronApp.evaluate). |
| no report when state unchanged; reports rounded content height only on change; drops measurement on state change | 3     | R    | 30     | Dedupe/rounding/measurement-reset logic; fails if the hook spams setLayout or lets one state's height size the other (resize loop).                                      |

### `apps/desktop/src/renderer/src/features/widget-surface/widget-surface.test.tsx`

| test / describe                                                                                                                                                                                                                                                                                                                                                                                                                                                      | decls | mark | ~lines | evidence                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| renders widget only; reports widget state; asks main to toggle panel; toggle label follows main; capture; chevron shows base w/o closing; Stop closes; ended card shows+clears; new session cancels card; bound accelerators (x2); Ask in both states; Checklist tab request; checklist highlight; checklist count from profile; follows rail edge; protection-off Open Settings; cutoff reply; base-app start reaches widget via session:changed; Retry down engine | 21    | E    | 300    | Each is 'control -> window.api spy count / fake emit -> DOM attribute'. The assertion target (fake api state) is the implementation of main; a real Electron run catches the same failure (unmounted hook, wrong channel) with the real IPC. E2E: widget-surface journey (see S3-A, S3-B, S3-C). |
| never carries one state's measured height into the other                                                                                                                                                                                                                                                                                                                                                                                                             | 1     | C    | 10     | Reports no height at all, so it is vacuous; the real check is use-window-layout 'drops the measurement'. Merge there.                                                                                                                                                                            |

### `apps/desktop/src/renderer/src/features/widget/session-status.test.ts`

| test / describe                                                                                   | decls | mark | ~lines | evidence                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| deriveSessionStatusKind base priority (9 cases) + health ordering/down/stopped/saving + label key | 14    | R    | 120    | Pure priority state machine; trips on any reorder of the saving>down>failed>thinking>... chain. Homogeneous; ideal as one it.each table (suggest, not required). |

### `apps/desktop/src/renderer/src/features/widget/use-ask-widget-status.test.ts`

| test / describe                                                                                                                                        | decls | mark | ~lines | evidence                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| starts idle; chunk types -> answering/error/idle; clearReady; reset on session change; late terminal from old askId (F16); new run with terminal first | 8     | R    | 120    | Folds ask:chunk stream into status; late-terminal bug (F16) is a real race. Pure reducer behind renderHook.                                                     |
| 'done' reads ready, sticky until clearReady                                                                                                            | 1     | F    | 18     | Second `expect(status).toBe('ready')` runs with no event or time between: vacuous. Assert after an unrelated non-terminal chunk / rerender that ready persists. |

### `apps/desktop/src/renderer/src/features/widget/use-held-status-kind.test.ts`

| test / describe                                                                                                   | decls | mark | ~lines | evidence                                                                                 |
| ----------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------- |
| min-display-time hold: half-second blip held, long work released at once, failure/pause never held, hold restarts | 4     | R    | 45     | Timer state machine with fake timers; trips if the dot flickers or a failure is delayed. |

### `apps/desktop/src/renderer/src/features/widget/use-shown-rail-state.test.ts`

| test / describe                                                    | decls | mark | ~lines | evidence                                                       |
| ------------------------------------------------------------------ | ----- | ---- | ------ | -------------------------------------------------------------- |
| slide-out delay both directions; first state immediate; zero delay | 4     | R    | 35     | Timer state machine; trips if slim rail floats in wide window. |

### `apps/desktop/src/renderer/src/features/widget/widget.test.tsx`

| test / describe                                                                                                                                                                                                                                                                           | decls | mark | ~lines | evidence                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slim: exact slim stack; none of expanded rows                                                                                                                                                                                                                                             | 2     | E    | 30     | Markup inventory (change-detector) over a rail whose real behaviour is only visible in the window. E2E: widget rail smoke slim/expanded (S3-A).                                                                                 |
| Slim: dash when no checklist; status in glyph tooltip; red VISIBLE block while protection off                                                                                                                                                                                             | 3     | R    | 40     | Prop->DOM render rules; VISIBLE block is a privacy indicator.                                                                                                                                                                   |
| Slim: fires its callbacks                                                                                                                                                                                                                                                                 | 1     | D    | 17     | Pattern: restates wiring with spies; real wiring covered by widget-surface (E). Retention: none.                                                                                                                                |
| Slim: highlights checklist button on Checklist tab                                                                                                                                                                                                                                        | 1     | C    | 8      | Duplicates 'checklist row: highlights only while panel on Checklist tab' and widget-surface equivalent. One owner: widget-surface E.                                                                                            |
| Expanded: profile block name/summary/open button; selectors + display by name and 5K chip                                                                                                                                                                                                 | 2     | E    | 25     | Needs real profile data and display list. E2E: S3-A (seeded userData profile) + S3-D.                                                                                                                                           |
| Expanded: elapsed in header; ME/CALL meters present                                                                                                                                                                                                                                       | 2     | D    | 17     | Tautological prop echo (elapsed '10:04' -> text) / role-existence of markup. Retention: none.                                                                                                                                   |
| Expanded: mic row always present, reads Off                                                                                                                                                                                                                                               | 1     | R    | 8      | Layout-stability rule (row never vanishes) - uncertain value but cheap.                                                                                                                                                         |
| Expanded: Capture/Ask shortcuts and toggle title; Show panel while hidden; rail side icon                                                                                                                                                                                                 | 3     | C    | 30     | Same facts asserted in widget-surface (accelerator, toggle name, data-side). Merge into those.                                                                                                                                  |
| Expanded: collapses from own button                                                                                                                                                                                                                                                       | 1     | D    | 11     | Spy callback. Retention: none.                                                                                                                                                                                                  |
| Checklist row: done/total + progress; Empty; unknown count                                                                                                                                                                                                                                | 3     | R    | 25     | Render rules for count states; cheap and precise.                                                                                                                                                                               |
| Checklist row: highlights only on Checklist tab                                                                                                                                                                                                                                           | 1     | C    | 10     | Third copy of the same assertion (slim, surface, here).                                                                                                                                                                         |
| Checklist row: asks for Checklist tab when pressed                                                                                                                                                                                                                                        | 1     | D    | 12     | Spy callback.                                                                                                                                                                                                                   |
| Ask: runs the ask straight away                                                                                                                                                                                                                                                           | 1     | D    | 13     | Spy callback; surface test 'runs ask-about-the-call from Ask' hits real handler.                                                                                                                                                |
| Pause/stop: only Pause while running; only Resume while paused; paused status + note                                                                                                                                                                                                      | 3     | R    | 45     | Conditional controls and paused label; component state rules.                                                                                                                                                                   |
| Pause/stop: pending-count name on Stop; says once in fixed words that ending drops work                                                                                                                                                                                                   | 2     | C    | 20     | Stop name/no digit also asserted in widget-surface; confirm text in End describe.                                                                                                                                               |
| Pause/stop: no processing notice while segments transcribe                                                                                                                                                                                                                                | 1     | D    | 7      | Asserts absence of a removed notice (change-detector).                                                                                                                                                                          |
| Callbacks: fires every expanded control's callback                                                                                                                                                                                                                                        | 1     | D    | 33     | One big spy-wiring test; every callback is also hit through real handlers in widget-surface.                                                                                                                                    |
| Exposing: Hidden/Clicks chips; loud when protection suspended; click-through; both                                                                                                                                                                                                        | 4     | R    | 45     | Privacy-state indicators, prop->DOM; a missed VISIBLE chip is a privacy defect.                                                                                                                                                 |
| Exposing: opens Settings from the block without ending session                                                                                                                                                                                                                            | 1     | C    | 14     | Duplicate of widget-surface 'opens base app from protection-off block'.                                                                                                                                                         |
| Status: Listening default / no visible number                                                                                                                                                                                                                                             | 1     | R    | 10     | Accessibility rule (count only in accessible name).                                                                                                                                                                             |
| Status: Paused; Transcribing; Thinking; Something failed                                                                                                                                                                                                                                  | 4     | C    | 45     | Label mapping already owned by session-status table; fold in.                                                                                                                                                                   |
| Status: click opens panel when hidden / does nothing when visible; Answer ready clears once panel shown                                                                                                                                                                                   | 3     | E    | 50     | Needs real panel visibility. E2E: S3-C (Ask -> answer-ready dot -> open panel clears it).                                                                                                                                       |
| Health: explains down state with the one action; missed audio text; no notice while live                                                                                                                                                                                                  | 3     | R    | 30     | Reason->copy mapping, action dispatch ('download-model'), 12 s formatting.                                                                                                                                                      |
| Health: down never Listening; lost-mic label; saving label                                                                                                                                                                                                                                | 3     | C    | 35     | Derived by session-status tests; here only label render.                                                                                                                                                                        |
| End asks first: opens block (title/text/both buttons); focus on Keep going; Keep going; Esc; order after Ask + replaces End; End runs flow once; slim End expands to ask; slim Keep going restores slim; slim confirm ends once; expanded Keep going leaves expanded                      | 10    | R    | 140    | Destructive-action guard (a stray Enter must not end the call) and slim/expanded restore state machine; props-only, cheap. Failure: call ended accidentally.                                                                    |
| Session ended card: replaces controls; drops open confirm when session ends                                                                                                                                                                                                               | 2     | R    | 38     | Render/state rule under prop change.                                                                                                                                                                                            |
| Capture flash: flashes then clears; restarts mid-flash                                                                                                                                                                                                                                    | 2     | R    | 25     | Timer/animation-key logic.                                                                                                                                                                                                      |
| Capture flash: slim rail too                                                                                                                                                                                                                                                              | 1     | C    | 8      | Same hook; add as a row of the first test.                                                                                                                                                                                      |
| Selector rows: draw mic row/level; display row+resolution; ask main to open mic menu (content) and display menu; re-press closes; stays closed when main refuses; keyboard open; switches mic; switches display (+error); focus returns; pushes new content while open; closes on unmount | 12    | E    | 200    | Heavy mocks: window.api, captureEngine.getSnapshot, navigator.mediaDevices, popover IPC. The failure that matters (popover window never opens/closes, selection not applied) only shows in the real two-window flow. E2E: S3-D. |
| Selector rows: pinned mic OS no longer lists shown unavailable; row Off cannot open                                                                                                                                                                                                       | 2     | R    | 35     | Pure render rules for unavailable/off.                                                                                                                                                                                          |

### `apps/desktop/src/renderer/src/lib/log.test.ts`

| test / describe                                                                                                                        | decls | mark | ~lines | evidence                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| forwards level/event/fields; omits fields; logError payload (Error and non-Error); global onerror once per surface; unhandledrejection | 6     | R    | 85     | Renderer->main log payload shape and one-time install. Mocks window.api.log.record but asserts payload contract; cheap. |

### `apps/desktop/src/renderer/src/test/fake-api.test.ts`

| test / describe                                            | decls | mark | ~lines | evidence                                                                                                                                 |
| ---------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| settings.update drops fields outside SETTINGS_PATCH_FIELDS | 1     | D    | 28     | Test-only seam: tests the test double. Disappears when renderer tests migrate to e2e; the real allow-list belongs in settings.ipc tests. |

### `apps/desktop/src/renderer/src/test/no-composed-prompt.test.ts`

| test / describe                                               | decls | mark | ~lines | evidence                                                                                                                                                              |
| ------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ASSIST_ME_INSTRUCTION text appears nowhere under src/renderer | 1     | D    | 60     | Pattern: grep of source. Retention: weak (privacy intent); uncertain. A fixture-free e2e check that the panel DOM never shows the instruction would be more credible. |

### `apps/desktop/src/renderer/src/ui/yui-face.test.tsx`

| test / describe                            | decls | mark | ~lines | evidence                                                       |
| ------------------------------------------ | ----- | ---- | ------ | -------------------------------------------------------------- |
| decorative by default, named when labelled | 1     | R    | 8      | a11y contract of the status glyph.                             |
| carries state/tone as data attributes      | 1     | D    | 5      | Pass-through of props to attributes (restates implementation). |
| defaults to idle                           | 1     | R    | 4      | Default contract, uncertain.                                   |

### `apps/desktop/src/shared/models/llm-catalog.test.ts`

| test / describe                                                                                                    | decls | mark | ~lines | evidence                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| every entry carries required fields; unverified entries carry no bytes/sha256; lookup by id/null; smuggle-guard x3 | 6     | R    | 58     | Catalog schema + 'no unmeasured number' rule + guard; trips on a bad catalog edit.                                                                                                 |
| refuses to call an unverified entry runnable                                                                       | 1     | F    | 6      | Depends on shipped data having an unverified entry (test says it is pointless once all measured; nested describe throws at collection time). Build a constructed unverified entry. |

### `apps/desktop/src/shared/models/parakeet-catalog.test.ts`

| test / describe                                                                                                                            | decls | mark | ~lines | evidence                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | ----------------------------------------------------------------------------------------- |
| four files with size/digest; URL pinned to revision; accepts shipped; refuses no digest; refuses path traversal; refuses unpinned revision | 6     | R    | 52     | Download integrity/security (sha256, traversal, pinned revision).                         |
| sums files for download size (literal 670,478,772)                                                                                         | 1     | F    | 5      | Copied constant; breaks on a legitimate catalog bump. Assert equals sum of files[].bytes. |

### `apps/desktop/src/shared/models/transcription-options.test.ts`

| test / describe                                | decls | mark | ~lines | evidence                                                                                   |
| ---------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------ |
| names the installed checkpoint (label)         | 1     | R    | 7      | Label is tied to sherpa model dir; uncertain (copied literal) but a real mismatch failure. |
| claims 25 languages not '\*'; en/es yes, ja no | 1     | F    | 8      | Length 25 is a copied constant; keep en/es/ja assertions only.                             |
| every option detectsLanguage === true          | 1     | D    | 8      | Copied data flag over the one-element list.                                                |
| languageCoverage count/list/all                | 3     | R    | 20     | Pure function branches.                                                                    |

### `apps/desktop/src/shared/rail-popover.test.ts`

| test / describe                                                                                                        | decls | mark | ~lines | evidence                                  |
| ---------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------- |
| inferMicMeta table, case-insensitive, unplaceable -> null, specificity; resolutionClass physical px, fallback, scale 0 | 7     | R    | 52     | Pure classification/math. Table-friendly. |

### `apps/desktop/src/shared/source-policy.test.ts`

| test / describe                     | decls | mark | ~lines | evidence                                                                                                                         |
| ----------------------------------- | ----- | ---- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| resolveSourcePolicy matrix (5)      | 5     | R    | 40     | Privacy contract: what profile/transcript/image is attached per action. Restates table but is the retention-bar policy contract. |
| effectiveAction legacy defaults (3) | 3     | R    | 14     | Backward-compat default.                                                                                                         |

### `apps/desktop/src/shared/types/ai.test.ts`

| test / describe                               | decls | mark | ~lines | evidence                                                                                 |
| --------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------- |
| Parakeet implemented, gemini-live/whisper not | 1     | R    | 6      | Config contract (Settings, Home, main agree).                                            |
| IMPLEMENTED modes only name existing modes    | 1     | D    | 5      | Tautological: `satisfies readonly TranscriptionMode[]` already enforces at compile time. |

### `apps/desktop/src/shared/types/ask-action-kinds.check.test.ts`

| test / describe                       | decls | mark | ~lines | evidence                                                                                                                                                                                  |
| ------------------------------------- | ----- | ---- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ASK_ACTIONS / ASK_ACTION_KINDS parity | 1     | F    | 24     | Real guard is the type-level assignment (only enforced if tsc includes this file); runtime `length` asserts are tautological (array copies). Keep sorted-equality, drop the length lines. |

### `apps/desktop/src/shared/types/platform.test.ts`

| test / describe                                               | decls | mark | ~lines | evidence                                                                                                 |
| ------------------------------------------------------------- | ----- | ---- | ------ | -------------------------------------------------------------------------------------------------------- |
| isPlatform exactly three; Node names mapped; unknown -> linux | 3     | R    | 28     | Mapping contract; first test iterates PLATFORMS (partly tautological) but the 'darwin' negative is real. |

### `apps/desktop/src/shared/types/rail-popover.test.ts`

| test / describe                                                                    | decls | mark | ~lines | evidence                                        |
| ---------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------------- |
| IPC payload guards: anchor, content (accept/reject), menus/close reasons/selection | 4     | R    | 50     | Boundary validators for untrusted IPC payloads. |

### `apps/desktop/src/shared/types/session.test.ts`

| test / describe                                                                   | decls | mark | ~lines | evidence                                  |
| --------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------- |
| isSessionSettings accept/reject, legacy w/o localReasoningModelId, any-string id  | 3     | R    | 45     | Stored-session compatibility.             |
| readSessionSettings: retired local-whisper normalised; unknown/malformed rejected | 2     | R    | 30     | Migration of on-disk sessions (ADR-0025). |
| isSessionWindowLayout accepts two states, ignores stale panel field               | 2     | R    | 15     | IPC guard.                                |

### `apps/desktop/src/shared/types/settings-validation.test.ts`

| test / describe                                                    | decls | mark | ~lines | evidence                                        |
| ------------------------------------------------------------------ | ----- | ---- | ------ | ----------------------------------------------- |
| validateSettingsPatch recap mode, setupVersion, microphoneDeviceId | 6     | R    | 40     | Settings IPC input validation (it.each tables). |

### `apps/desktop/src/shared/types/shortcuts.test.ts`

| test / describe                                                            | decls | mark | ~lines | evidence                                                                       |
| -------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------ |
| SHORTCUT_ACTIONS contains exactly the three kept actions                   | 1     | D    | 5      | Copied export list; parity test below already ties definitions to the actions. |
| default accelerators for togglePanel / askAboutTheCall / captureScreenshot | 3     | C    | 18     | Same shape x3: one it.each default table (retain as defaults contract).        |
| one definition per action; no duplicate default accelerator per platform   | 2     | R    | 25     | Real invariant (silent dead shortcut on collision).                            |

### `apps/desktop/src/shared/types/surface.test.ts`

| test / describe                             | decls | mark | ~lines | evidence                                       |
| ------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------- |
| resolveSurface per surface; unknown -> main | 2     | R    | 15     | Window routing fallback; blank window failure. |

### `apps/desktop/src/shared/types/transcription.test.ts`

| test / describe                          | decls | mark | ~lines | evidence                                      |
| ---------------------------------------- | ----- | ---- | ------ | --------------------------------------------- |
| SEGMENT_END_REASONS exactly three; guard | 1     | D    | 9      | Copied export list; the guard is a one-liner. |

### `apps/server-hono/src/test/account.test.ts`

| test / describe                                                                                                                                                            | decls | mark | ~lines | evidence                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 without session; null plan; cancel 404; create/switch/cancel same row; bad plan kind 400; Macs grace + revoke frees seat; cross-user revoke 404; magic link -> session | 8     | R    | 165    | Real HTTP+DB integration (in-process Hono, Neon branch): auth gate, ownership (security), plan/seat contract. Cheap relative to value. Needs DATABASE_URL (.env.test). |

### `apps/server-hono/src/test/todo.test.ts`

| test / describe                               | decls | mark | ~lines | evidence                                                                                                                                |
| --------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| health; 401 unauth create; create/list/delete | 3     | R    | 45     | Real integration, but it is the template's Todo example; delete the file together with the Todo feature if that is removed (uncertain). |

### `apps/web-hono/src/__tests__/routes.test.ts`

| test / describe                                                                                                                                                                                                              | decls | mark | ~lines | evidence                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| dashboard guard: redirect with next, keeps query, lets signed-in through; index redirect; login validateSearch (mode, error code, unsafe next), signed-in redirect, signed-out shows; /account legacy 301s and next handling | 12    | R    | 105    | Auth gate and open-redirect sanitisation on route functions; fails if a signed-out user reaches /dashboard or `next` becomes an open redirect. |
| dashboard layout renders on the client only (ssr:false)                                                                                                                                                                      | 1     | R    | 3      | Config contract (ADR-0055); uncertain, restates option.                                                                                        |

### `apps/web-hono/src/components/account/__tests__/account-page.test.tsx`

| test / describe                                                                                                                                                          | decls | mark | ~lines | evidence                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| switches copy between tabs                                                                                                                                               | 1     | D    | 11     | Copy literals (change-detector).                                                                                          |
| Google first, primary style, Apple second                                                                                                                                | 1     | F    | 11     | Asserts CSS class names; assert order via roles/data attributes, not class.                                               |
| disables submit until email valid; clears callback error on tab switch; inline error when sending fails; provider-not-configured message; unknown error code never shown | 5     | R    | 60     | Form state + never reflecting URL error text (security-ish). Mocked authClient is fine here.                              |
| asks for no plan when signing up                                                                                                                                         | 1     | D    | 6      | Absence of a removed feature.                                                                                             |
| magic link signup/signin callback+errorCallback URLs; next kept (signin, signup); social provider args; cancelled and expired code messages                              | 7     | C    | 75     | Same assertion with different literals; one it.each over (mode,next)->(callbackURL,errorCallbackURL) and (code)->message. |

### `apps/web-hono/src/components/dashboard/__tests__/billing-and-how.test.tsx`

| test / describe                                                            | decls | mark | ~lines | evidence                                                                                                                               |
| -------------------------------------------------------------------------- | ----- | ---- | ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| billing: never shows card/expiry/invoice rows                              | 1     | F    | 16     | Negative regexes (4242, visa) are vacuous against a fixture that cannot contain them; keep the two positive 'no payment method' texts. |
| billing: next charge computed ($288 / date); none without plan or canceled | 2     | R    | 16     | Money/date math presented to the user.                                                                                                 |
| How tab renders every FAQ entry                                            | 1     | D    | 11     | Tautological: iterates the same FAQ constant it renders; length 5 is a copied count.                                                   |

### `apps/web-hono/src/components/dashboard/__tests__/dashboard-shell.test.tsx`

| test / describe                                                                                                                       | decls | mark | ~lines | evidence                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------------ |
| email + initials; logo link and no Download link; pages are real links with aria-current; navigates by URL; AccountGate loading/error | 5     | R    | 65     | Real router, initials derivation, 'no download without verified build' claim guard.                          |
| calls onSignOut from nav                                                                                                              | 1     | E    | 6      | Spy callback. Web E2E: sign out returns to /login and /dashboard redirects (needs a web Playwright project). |
| AccountGate renders children with the account                                                                                         | 1     | D    | 5      | Tautological pass-through.                                                                                   |

### `apps/web-hono/src/components/dashboard/__tests__/macs-tab.test.tsx`

| test / describe                                                                                                        | decls | mark | ~lines | evidence                                                                    |
| ---------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------- |
| lists each Mac with status/offline days/relative time and seat count; add-a-seat coming soon not a button; empty state | 3     | R    | 38     | Render rules on top of server-computed status.                              |
| sign out a Mac revokes that device                                                                                     | 1     | E    | 5      | Mocked mutation hook. Web E2E / covered server-side by account.test revoke. |

### `apps/web-hono/src/components/dashboard/__tests__/plan-tab.test.tsx`

| test / describe                                                                                                                               | decls | mark | ~lines | evidence                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------------------------------------------ |
| Cloud trial shows days left/price/first charge; trial starts on activation; canceled has no cancel button; asks confirmation before canceling | 4     | R    | 50     | Pricing math ($288 yearly), cancel confirmation gate.                                                  |
| does not invent Cloud usage numbers                                                                                                           | 1     | D    | 5      | Asserts absence of a fixture-specific string (12.4).                                                   |
| choose License / switch plan call select mutation                                                                                             | 2     | E    | 15     | Mocked mutation hooks; account.test already covers the API. Web E2E: pick plan, reload, plan persists. |

### `apps/web-hono/src/components/dashboard/__tests__/settings-tab.test.tsx`

| test / describe                                                                 | decls | mark | ~lines | evidence                                                  |
| ------------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------- |
| email readonly + deletion note; Save disabled until changed; server error shown | 3     | R    | 25     | Form rules.                                               |
| saves name via authClient.updateUser (trimmed)                                  | 1     | E    | 8      | Mocked authClient. Web E2E: rename persists after reload. |
| signs out of this browser                                                       | 1     | D    | 5      | Spy callback.                                             |

### `apps/web-hono/src/components/landing/__tests__/features-page.test.tsx`

| test / describe                                                     | decls | mark | ~lines | evidence                                                           |
| ------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------ |
| one h1, six anchors resolve, 24 cards                               | 1     | F    | 14     | Anchors-resolve is a real check; `24` cards is a copied count.     |
| eight FAQ details kept, Spanish text present                        | 1     | D    | 7      | Copied count + copy literal.                                       |
| closing CTA points to Home use cases; marks Features current in nav | 2     | R    | 20     | Link targets / aria-current.                                       |
| switch language without leaving Features                            | 1     | C    | 12     | Logic is `otherLocalePath`, already tested in locale-routing.test. |

### `apps/web-hono/src/components/landing/__tests__/landing-page.test.tsx`

| test / describe                                                                                                                           | decls | mark | ~lines | evidence                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| one h1 per locale (copy asserted)                                                                                                         | 1     | F    | 9      | Keep h1 count, drop headline copy.                                                                                                                                           |
| never labels a link as download; nav account links; hero example sequence; use-case panel switch; arrow/Home/End keyboard; pricing claims | 6     | R    | 95     | Product-honesty guard (no verified build), a11y keyboard contract, timed state machine. Pricing literals are change-detectors but carry the 'not on sale' claim (uncertain). |
| Spanish destinations; switch language same page                                                                                           | 2     | C    | 20     | Fold into locale-routing it.each.                                                                                                                                            |
| use-case selector names four scenarios, selects meetings by default                                                                       | 1     | F    | 22     | Copy list of tab names; keep aria-selected/labelledby default.                                                                                                               |

### `apps/web-hono/src/lib/__tests__/locale-routing.test.ts`

| test / describe                                       | decls | mark | ~lines | evidence                |
| ----------------------------------------------------- | ----- | ---- | ------ | ----------------------- |
| localeFromPathname, pageFromPathname, otherLocalePath | 6     | R    | 40     | Pure routing functions. |

### `apps/web-hono/src/lib/__tests__/seo.test.ts`

| test / describe                                     | decls | mark | ~lines | evidence                                                              |
| --------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------- |
| Features canonical + reciprocal hreflang alternates | 1     | R    | 12     | SEO contract.                                                         |
| page-specific titles (literal strings)              | 1     | F    | 14     | Pins marketing copy; assert titles differ per page and are non-empty. |

### `apps/web-hono/src/lib/auth/__tests__/safe-next.test.ts`

| test / describe                                                                             | decls | mark | ~lines | evidence                  |
| ------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------- |
| same-origin kept; absolute/protocol-relative/javascript rejected; non-strings/control chars | 3     | R    | 25     | Open-redirect protection. |

### `packages/application/src/accounts/__tests__/accounts.test.ts`

| test / describe                                                                                                                 | decls | mark | ~lines | evidence                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------------------------------------------------------------------------- |
| account use cases with in-memory repos (null plan, name, trial clock, switch, cancel, 404, devices list, free seat, cross-user) | 10    | R    | 105    | Real use-case logic over faithful in-memory repos; overlaps server account.test but is cheaper and precise. |

### `packages/application/src/todos/__tests__/create-todo.test.ts`

| test / describe                                | decls | mark | ~lines | evidence                                                                                            |
| ---------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------------------------------- |
| attaches userId and delegates to repository    | 1     | D    | 13     | Mocks implementing the assertion (repo.create toHaveBeenCalledWith).                                |
| passes use case's userId, not one from payload | 1     | F    | 13     | Payload has no userId, so cannot distinguish; pass a hostile userId in payload and assert override. |

### `packages/domain/src/accounts/__tests__/accounts.test.ts`

| test / describe                                                                                                          | decls | mark | ~lines | evidence                                |
| ------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | --------------------------------------- |
| deviceStatusAt boundaries (24 h, grace days, day 14, skew); trialEndsAtFrom; reactivatedStatus; views price/ISO/no leaks | 11    | R    | 78     | Billing/seat rules at exact boundaries. |

### `packages/domain/src/schemas/__tests__/todo.test.ts`

| test / describe                                                                 | decls | mark | ~lines | evidence                                          |
| ------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------- |
| todo schemas: accepts, empty title message, >500, null category, partial update | 5     | R    | 25     | Schema contract (template; goes if Todo removed). |

### `packages/i18n/src/__tests__/parity.test.ts`

| test / describe                              | decls | mark | ~lines | evidence                             |
| -------------------------------------------- | ----- | ---- | ------ | ------------------------------------ |
| es has same keys as en; no empty translation | 2     | R    | 30     | Missing translation reaches runtime. |

### `packages/infra-auth/src/config/email-password.test.ts`

| test / describe                                                   | decls | mark | ~lines | evidence              |
| ----------------------------------------------------------------- | ----- | ---- | ------ | --------------------- |
| flag only exactly 'enabled'; local allowed; deployed host refused | 3     | R    | 20     | Security config gate. |

### `packages/infra-auth/src/config/magic-link.test.ts`

| test / describe                                                                                      | decls | mark | ~lines | evidence                                            |
| ---------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------- |
| isLocalAuthUrl table; sender selection; refuses without key on deployed host and never logs the link | 5     | R    | 75     | Prevents magic links leaking to logs in production. |

### `packages/infra-email/src/__tests__/email-service.test.ts`

| test / describe                                                               | decls | mark | ~lines | evidence                                               |
| ----------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------ |
| EmailService builds message; provider failure propagates; sign-in sender text | 3     | R    | 60     | Recording fake provider asserts real composed message. |

### `packages/infra-email/src/__tests__/resend.provider.test.ts`

| test / describe                                                                                    | decls | mark | ~lines | evidence                                  |
| -------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ----------------------------------------- |
| posts to Resend with bearer; non-2xx/non-JSON/network errors never leak key; global fetch fallback | 5     | R    | 95     | HTTP contract and secret-leak protection. |

### `packages/infra-email/src/__tests__/sign-in-link.test.tsx`

| test / describe                                                       | decls | mark | ~lines | evidence                          |
| --------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------- |
| HTML link x2 with escaping; plain text; no <img>; hostile URL escaped | 4     | R    | 40     | Email content + injection safety. |

### `packages/overlay-core/src/atomic-file.test.ts`

| test / describe                                                                                                                                                                         | decls | mark | ~lines | evidence                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| computeRevision deterministic/different/16-hex; readRevisioned missing/existing; create, mkdirp, reject create-over, update on match, reject stale, error carries current, no temp left | 12    | R    | 110    | Optimistic-concurrency storage primitive; trips on lost update.                                                                                                                                     |
| crash between temp write and rename leaves target intact                                                                                                                                | 1     | F    | 22     | Vacuous: the test writes a stray temp file itself and reads the untouched original; never exercises the writer failing mid-write. Inject failure at rename and assert target intact + temp cleaned. |

### `packages/overlay-core/src/audio-math.test.ts`

| test / describe                                                   | decls | mark | ~lines | evidence                         |
| ----------------------------------------------------------------- | ----- | ---- | ------ | -------------------------------- |
| computeRms (7), rmsToDbfs (4), floatTo16BitPcm, downmixToMono (3) | 15    | R    | 85     | Numeric reference values; cheap. |

### `packages/overlay-core/src/base-instructions.test.ts`

| test / describe                                                           | decls | mark | ~lines | evidence                                                                                      |
| ------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------------------------- |
| non-empty static string                                                   | 1     | D    | 4      | Tautological.                                                                                 |
| legacy text matches /memory assistant/, /not a teleprompter/, /inventing/ | 2     | D    | 8      | Greps prose of the legacy constant; the exact legacy text is owned by profile-migration.test. |
| BASE equals seed; legacy kept; seed lacks 'memory assistant'              | 1     | C    | 10     | Move into profile-migration.test.                                                             |

### `packages/overlay-core/src/bootstrap.test.ts`

| test / describe                                                                                    | decls | mark | ~lines | evidence                                 |
| -------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------- |
| default seeds exactly interview+meeting; slug derivation; create both; idempotent; keep customised | 5     | R    | 45     | First-run data + no-overwrite guarantee. |

### `packages/overlay-core/src/bounded-transcript.test.ts`

| test / describe                                                                                        | decls | mark | ~lines | evidence                                               |
| ------------------------------------------------------------------------------------------------------ | ----- | ---- | ------ | ------------------------------------------------------ |
| mergeTurns, buildBoundedTranscript (window/caps/truncate/checkpoint), gaps, audio-time turn boundaries | 12    | R    | 185    | What the model sees: payload size bounds and ordering. |

### `packages/overlay-core/src/checklist.test.ts`

| test / describe                          | decls | mark | ~lines | evidence                    |
| ---------------------------------------- | ----- | ---- | ------ | --------------------------- |
| parse/serialize/ids/collisions/roundtrip | 13    | R    | 95     | Storage format, stable ids. |

### `packages/overlay-core/src/confidential-policy.test.ts`

| test / describe                                              | decls | mark | ~lines | evidence                                                                                       |
| ------------------------------------------------------------ | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------- |
| hard stop, allow non-confidential, allow local-available (3) | 4     | R    | 30     | Security gate: nothing sent for confidential profiles.                                         |
| token carries which decision produced it                     | 1     | C    | 5      | Duplicate of 'allows non-confidential even when local unavailable' (token.confidential false). |

### `packages/overlay-core/src/core-instructions.test.ts`

| test / describe                                                                                                  | decls | mark | ~lines | evidence                                                 |
| ---------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | -------------------------------------------------------- |
| locale substitution; English fallback no placeholder; compose heading placement/general note; actionQuestion (2) | 6     | R    | 45     | Prompt assembly logic.                                   |
| states precedence rule and answer-first shape (greps prompt prose)                                               | 1     | D    | 8      | Copied prompt wording; changes whenever prompt is tuned. |
| composeInstructions deterministic                                                                                | 1     | D    | 6      | Tautological pure-function repeat.                       |

### `packages/overlay-core/src/digest.test.ts`

| test / describe                                                                                                                                                                                                                  | decls | mark | ~lines | evidence                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------- |
| buildDigestTranscript (2+ordering+gaps); history parse/serialize; appendDigestToHistory trim                                                                                                                                     | 10    | R    | 110    | Digest input and history.md storage format.                            |
| runSessionDigest: not-found; resolveProvider gets exact sessionId; success; already-complete; cap -> failed; lastError dropped during run; deadline; abort refund; cancelled last attempt; resolver throws; confidential refused | 11    | R    | 330    | Retry/refund/cap/confidential state machine with ports faked, real fs. |
| genuine failure on last allowed attempt ends failed                                                                                                                                                                              | 1     | C    | 22     | Covered by the cap test iteration; add lastError assertion there.      |

### `packages/overlay-core/src/echo-filter.test.ts`

| test / describe                                                                                 | decls | mark | ~lines | evidence                                                                    |
| ----------------------------------------------------------------------------------------------- | ----- | ---- | ------ | --------------------------------------------------------------------------- |
| diceCoefficient (4), detectEcho (12), flagEcho (3), excludeFlaggedEcho (3), shared fixtures (1) | 23    | R    | 205    | Echo thresholds/window; wrong behaviour double-counts or drops real speech. |

### `packages/overlay-core/src/event-log.test.ts`

| test / describe                                                                                                                                                                                                                           | decls | mark | ~lines | evidence                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| validators accept/reject (it.each), 2026-09 ask fields, parseEventLog (9), writer: missing file, append, echo roundtrip, mid-line crash truncation, no base64 in screen events, duration/explanation/recap/gap validation, forward compat | 22    | R    | 300    | Durable session log format and crash recovery.                                                                                           |
| isValidSessionEvent does not reject data-URI imageRef                                                                                                                                                                                     | 1     | R    | 20     | Pins a boundary decision (uncertain; arguably should reject).                                                                            |
| crash 'at a line boundary' via no-op truncate to current length                                                                                                                                                                           | 1     | F    | 20     | Vacuous (truncate to full length changes nothing); duplicate of append test. Remove or truncate at a boundary strictly less than length. |
| appends visible on next read                                                                                                                                                                                                              | 1     | C    | 10     | Same as the first writer test.                                                                                                           |

### `packages/overlay-core/src/frontmatter.test.ts`

| test / describe                         | decls | mark | ~lines | evidence                                                    |
| --------------------------------------- | ----- | ---- | ------ | ----------------------------------------------------------- |
| parse (9), serialize (3), roundtrip (2) | 14    | R    | 150    | Hand-editable profile file format; unknown lines preserved. |

### `packages/overlay-core/src/level-meter.test.ts`

| test / describe                                | decls | mark | ~lines | evidence                             |
| ---------------------------------------------- | ----- | ---- | ------ | ------------------------------------ |
| create, push, read/decay                       | 11    | R    | 90     | Math/state.                          |
| stopped channel falls to zero (readings table) | 1     | C    | 12     | Restates decay + reaches-zero tests. |

### `packages/overlay-core/src/meetings.test.ts`

| test / describe                                                    | decls | mark | ~lines | evidence                                                                    |
| ------------------------------------------------------------------ | ----- | ---- | ------ | --------------------------------------------------------------------------- |
| create/list/rename; membership F2; delete F1; path traversal F4 x2 | 13    | R    | 245    | On-disk data safety: unassign without losing sessions, traversal rejection. |

### `packages/overlay-core/src/no-electron-dependency.test.ts`

| test / describe                                                               | decls | mark | ~lines | evidence                                                                                                               |
| ----------------------------------------------------------------------------- | ----- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| package.json has no electron; no source imports electron; no process.platform | 3     | R    | 60     | Greps of source; uncertain - architectural portability rule (Phase 5 exit). Prefer a lint rule; keep until one exists. |
| event-log.ts has no app.getPath and signature regexes                         | 1     | D    | 12     | Pattern: regex on source signatures (change-detector).                                                                 |

### `packages/overlay-core/src/payload.test.ts`

| test / describe                                                                                                                                      | decls | mark | ~lines | evidence                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ | ------------------------------------------------------------------- |
| stable prefix order; omits empty notes/checklist; volatile order; omits screenshot; prefix identical across different volatile input (N8); full join | 7     | R    | 90     | Prompt-cache prefix stability; ordering.                            |
| prefix 'is a pure function' repeat; deliberately broken stand-in assembler                                                                           | 2     | D    | 25     | Tautological / asserts a local broken function differs from itself. |
| prefix contains none of volatile content; Date.now-derived volatile                                                                                  | 2     | C    | 28     | Same N8 invariant; fold into the first N8 test.                     |

## Summary

| mark  | declarations | ~test lines |
| ----- | ------------ | ----------- |
| R     | 425          | 4872        |
| F     | 14           | 202         |
| C     | 37           | 392         |
| E     | 48           | 664         |
| D     | 31           | 356         |
| total | 555          | 6486        |

Note: nothing was executed (read-only audit); pass/fail status is not verified. Counts are declarations, so an it.each table is 1.

## S3. Proposed e2e scenarios (Playwright \_electron.launch against the built app)

Common harness needs: seeded userData (profiles dir with an "Acme" profile incl. notes + checklist, settings.json, a closed prior session); capture engine stubbed or fed by Chromium fake devices (--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=fixture.wav) plus a switch to fake the Parakeet engine (otherwise the 650 MB model is needed); a fake Gemini HTTP server (base URL via env) that can stream, stall, and error; ability to fire global shortcuts from main (electronApp.evaluate); a way to stub screen.getAllDisplays.

- **S3-A Session widget journey.** Start a session from Home, widget appears slim, expand, see profile name/summary, hide/show panel, End -> confirm (Keep going first, then End) -> "Session ended" card -> clears; base app's session list shows it closed. Absorbs: widget-surface (renders widget only, reports widget state, toggle panel, toggle label follows main, chevron shows base w/o closing, Stop closes, ended card shows/clears, new session cancels card, rail edge, checklist count), widget.test Slim 'exact stack'/'none of expanded', Expanded profile block. Assert: window count/bounds, DOM roles in the widget window, session.json endedAt set, no session close on chevron.
- **S3-B Ask + panel cooperation.** With a session running, trigger Ask via the widget button and via the askAboutTheCall shortcut (both slim and expanded); fake Gemini streams an answer; assert the answer appears in the panel promptly (cutoff reply path answered by the widget window, not main's deadline), the request body contains profile + bounded transcript but no image for assist-me; Checklist button opens the Checklist tab and highlights; Capture button writes a screenshot file and flashes. Absorbs: widget-surface (Ask, bound accelerators, checklist tab/highlight, capture, cutoff reply), widget.test Ask/checklist rows. Needs: fake Gemini server, shortcut trigger.
- **S3-C Yui status.** Fake Gemini stalls then streams: dot shows Thinking, then Answer ready; clicking the dot opens the hidden panel and clears ready; a failing Gemini shows Something failed; Pause/Resume changes label. Absorbs: widget.test Status click/ready (3 E) and gives live coverage for the 4 C status rows.
- **S3-D Rail popover.** Expanded rail: open microphone menu (fake devices list), choose another mic, assert capture uses it and settings/session reflect it; open display menu with two stubbed displays, choose; Esc returns focus to the trigger; collapsing the rail closes the open menu; pinned mic unplugged shows unavailable. Absorbs: widget.test 'Selector rows' (12 E) + 'selectors and display by name'. Needs: fake media devices, stubbed displays.
- **S3-E Widget resize.** Expand/collapse and a content-height change resize the real BrowserWindow; no resize loop. Absorbs use-window-layout (3 E). Assert bounds via main.
- **S3-F Exposure/protection.** Turn content protection off in Settings; widget shows VISIBLE block; "Open Settings" from the block opens the base app without ending the session; click-through chip. Absorbs the 'protection-off Open Settings' surface row (and its widget.test duplicate).
- **S3-G Engine down + Retry (hard).** Fault-inject the sherpa process (env flag) so health goes down; widget shows Down + Retry; Retry restarts. Absorbs the last widget-surface row. Needs an engine fault-injection seam; consider leaving at unit level if that seam is too costly.
- **S3-W (web, optional, no harness exists).** Needs a new web Playwright project with a mail sink: sign in via magic link, pick plan, reload, plan persists, rename in Settings persists, sign out and /dashboard redirects. Would absorb the web 'E' rows (sign out, revoke Mac, select plan x2, save name). server-hono account.test already covers the API side, so this is low priority.

## S4. Suspected defects and weak tests

Nothing was run, so no confirmed failures. Items worth attention:

- **Pricing contradiction (live product inconsistency, tests pass because each pins its own number).** landing-page.test pins Yui Cloud at /month, /year, 500 questions/month; plan-tab/billing tests, domain accounts.test and server account.test pin Cloud at /month (/year) and License . One of the two is wrong or the landing is intentionally future pricing.
- **llm-catalog.test time bomb.** The nested describe throws an Error at collection time, and the test 'refuses an unverified entry runnable' states it is pointless once all entries are measured. The day every model is verified, the whole file fails to load (including the smuggle-guard tests).
- **Vacuous tests that cannot fail for the stated reason:** atomic-file 'crash between temp write and rename' (writes the stray temp file itself); event-log 'crash truncating exactly at a line boundary' (truncate to current length is a no-op); use-ask-widget-status 'ready is sticky' (repeated expect with no event between); widget-surface 'never carries one state's measured height' (never reports a height); ask-action-kinds.check runtime length asserts (array-copy tautology).
- **ask-action-kinds.check.test.ts** relies on tsc to enforce the type-level half; vitest does not typecheck. Only protective if the check-types script includes test files (uncertain).
- **server-hono integration tests** need DATABASE_URL pointing at a live Neon branch (.env.test); in an environment without it they will fail or be skipped (not verified how the suite handles that).
- **event-log 'isValidSessionEvent does not reject data-URI imageRef'** pins a gap as the expected behaviour; if the intent is "never base64 in the log", the validator should reject and this test should flip (uncertain, marked R).
- **widget.test.tsx** installs a global navigator.mediaDevices via Object.defineProperty in beforeEach and a captureEngine singleton; ordering coupling across tests is possible but not observed.

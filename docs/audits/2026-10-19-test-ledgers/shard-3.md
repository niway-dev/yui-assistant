# Test ledger, shard 3 (apps/desktop/src/main: 34 files, 7,223 lines, 377 declarations)

Counts are `it(...)` declarations (an `it.each` counts as one). Nothing was run; judgments come from reading each test and the code it exercises. Marks: R retain, F fix, C consolidate, E migrate to e2e, D delete.

Overall picture: this shard is mostly pure logic or real-fs/real-subprocess/real-HTTP tests (stores, parsers, download protocol, process supervision, redaction, state machines). Those are cheap and precise at unit level, so the shard is ~91% R. The e2e-migration candidates are few: the electron-mock wiring tests (global-shortcuts, transcription.ipc routing). Delete candidates are three.

## Per-file ledgers

### shortcuts/default-shortcuts.test.ts (24 lines)

| test                                      | decls | mark | evidence                                                                                                                                             |
| ----------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| binds the three kept shortcuts on macOS   | 1     | R    | Default-binding contract; trips if someone edits an accelerator.                                                                                     |
| same three on Windows/Linux               | 1     | C    | Compares win32/linux to darwin; fold into test 1 as `it.each(platform)`.                                                                             |
| resolves every action in SHORTCUT_ACTIONS | 1     | C    | Key-set equality; `shared/types/shortcuts.test.ts` already pins SHORTCUT_ACTIONS; fold into test 1 (`toEqual` already fails on a missing/extra key). |

### windows/display-recovery.test.ts (32)

| test                            | decls | mark | evidence                                                                                                                              |
| ------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| isReachable x3, rehomeBounds x1 | 4     | R    | Pure geometry (unplugged display, sliver threshold, centred rehome with exact numbers). Credible failure: window stranded off-screen. |

### windows/rail-placement-store.test.ts (36)

| test                                                  | decls | mark | evidence                                                           |
| ----------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------ |
| starts empty / remembers across reload / corrupt file | 3     | R    | Real file persistence incl. corrupt-JSON recovery; storage format. |

### overlay/platform-overlay-actions.test.ts (42)

| test                                | decls | mark | evidence                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| win32 call list exactly             | 1     | C    | `toEqual` of the literal list the function returns (change-detector). Fold the three platforms into one `it.each` table. Retention bar: the list is OS-API config from the spec, so keep the table, not three prose tests. Real-OS behaviour is covered by e2e overlay-acceptance (macOS). |
| darwin call list exactly            | 1     | C    | Same; the `skipTransformProcessType` flag is the load-bearing bit.                                                                                                                                                                                                                         |
| linux subset                        | 1     | C    | Same; the two `.some(...)` follow-ups restate the `toEqual` just above.                                                                                                                                                                                                                    |
| never includes setContentProtection | 1     | R    | Ordering/security rule (protection is applied separately right after construction).                                                                                                                                                                                                        |

### overlay/capture-visibility.test.ts (45)

| test                                   | decls | mark | evidence                                                                                                                       |
| -------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| starts protected on every construction | 1     | R    | Security default: never persisted/inherited.                                                                                   |
| reflects the last value set            | 1     | R    | State holder behaviour.                                                                                                        |
| fresh instance never sees previous     | 1     | C    | Same assertion as test 1 (`new ... .get()` is false) after a prior `set(true)`. Only adds "no static state"; fold into test 1. |
| resolveContentProtection x3            | 3     | R    | Truth table of a security gate (protect unless debug override; never if build cannot).                                         |

### transcription/replay-fixtures.test.ts (45)

| test                                  | decls | mark | evidence                                                                                                                                                             |
| ------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| returns nothing when env unset        | 1     | R    | Guard that production injects no audio by default.                                                                                                                   |
| decodes 16 kHz mono WAV per channel   | 1     | E    | Test-only seam whose only consumer is the e2e replay spec. `e2e/transcription-replay.spec.ts` fails loudly if decode breaks. E2E: transcription replay (scenario 2). |
| rejects a WAV that is not 16 kHz mono | 1     | R    | Cheap format guard.                                                                                                                                                  |

### overlay/glass-material.test.ts (47)

| test                                                   | decls | mark | evidence                                                                                            |
| ------------------------------------------------------ | ----- | ---- | --------------------------------------------------------------------------------------------------- |
| overlay: transparent, no OS material on every platform | 1     | R    | ADR-0047 contract; a stray `vibrancy` is a visible regression and invisible to other tests.         |
| overlay: square on macOS                               | 1     | C    | Copied option value (`roundedCorners:false`); fold into a single `it.each(platform)` options table. |
| overlay: shadow rules                                  | 1     | C    | Same; table row.                                                                                    |
| main: solid background with no OS material             | 1     | C    | `toEqual({backgroundColor:"#121318"})` copies a constant; fold into the next test and drop the hex. |
| main: never touches transparency or shadow             | 1     | R    | Real regression story (transparent framed window is unseeable).                                     |

### transcription/bundled-engines.test.ts (58)

| test                                                 | decls | mark | evidence                                                                                                          |
| ---------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------- |
| null without resources / dev layout / prefers bundle | 3     | R    | Path-resolution contract between dev and packaged layouts. E2E runs unpackaged so cannot see the packaged branch. |

### overlay/content-protection-gate.test.ts (60)

| test                                                                                                                                 | decls | mark | evidence                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| packaged default; dev default; cannot disable when packaged; only exactly "1" unpackaged; other values ignored; process.env fallback | 6     | R    | Security gate truth table. Note: test 1 title says "override or not" but passes `undefined` only (test 3 covers the override). |

### windows/load-renderer.test.ts (70)

| test                             | decls | mark | evidence                                                                                                                                                                                                                                           |
| -------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| dev server with surface query    | 1     | R    | URL construction contract.                                                                                                                                                                                                                         |
| built index with surface query   | 1     | R    | Same, loadFile branch.                                                                                                                                                                                                                             |
| popover surface                  | 1     | C    | Same two branches with a different literal ("popover"); make tests 1-2 `it.each(surface)`.                                                                                                                                                         |
| acceptance marker only on widget | 1     | D    | Pattern: test-only seam (a data: URL colour marker for the overlay acceptance harness). Second half only asserts `loadFile` was called (tautological). Retention verdict: no public contract; `e2e/overlay-acceptance` fails if the marker breaks. |

### transcription/sherpa-transcription.test.ts (89)

| test                                                                                                                                                   | decls | mark | evidence                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WAV round-trip, utterance framing, non-WAV rejected, empty result, one segment, mean log-prob x4 (average, real reply, absent/non-numeric, non-finite) | 9     | R    | Wire format and parser for the engine; uses a real captured reply shape. The "no opinion when absent" and "void when non-finite" cases guard a real defect class (a parse artefact silently dropping a segment). |

### thread/screenshot-store.test.ts (90)

| test                                     | decls       | mark | evidence                                                                    |
| ---------------------------------------- | ----------- | ---- | --------------------------------------------------------------------------- |
| resolve root                             | 1           | R    | Storage location contract (tiny).                                           |
| writes bytes, relative forward-slash ref | 1           | R    | Storage format; Windows backslash lesson recorded in the comment.           |
| creates the directory when missing       | 1           | C    | Test 2 starts from a fresh `userData` with no screenshots dir too; fold in. |
| distinct names at same millisecond       | 1           | R    | Collision guard.                                                            |
| data-URL round trip                      | 1           | R    | Format.                                                                     |
| null for missing file                    | 1           | R    | Error contract.                                                             |
| it.each of 5 traversal/shape rejections  | 1 (5 cases) | R    | Security (path traversal, absolute path, data URI).                         |

### permissions/permission-status.test.ts (92)

| test                                                                                                                                                                                   | decls       | mark | evidence                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---- | ------------------------------------------------------------------- |
| it.each macOS mic granted/denied/not-determined passthrough                                                                                                                            | 1 (3 cases) | R    | Platform decision logic.                                            |
| restricted -> denied; unknown -> granted; throw on darwin -> denied; throw on win -> granted; screen darwin; screen win never gated; mic win gated; linux ungated; checkAllPermissions | 9           | R    | Pure mapping with deliberate fail-open/closed choices per platform. |
| "reads macOS getMediaAccessStatus('denied') as denied"                                                                                                                                 | 1           | C    | Same case as the `it.each` "denied" row.                            |

### transcription/sherpa-process.test.ts (92)

| test                                                                                        | decls | mark | evidence                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| probes spaced >= 250 ms; spawn error rejects not throws; orphan record written then removed | 3     | R    | Real child process (`/bin/sh`), regression from the 2026-10-13 audit (61 probes in 19 ms) and the uncaught-exception hazard. Timing assertion (>=245) has little slack: slight flake risk. |

### overlay/overlay-window-state.test.ts (96)

| test                                                                                                                                | decls | mark          | evidence                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------- | -------------------------------------------------------------------------- |
| defaults; persist+reload; MIN floor; corrupt file; non-numeric repair; omit x/y; custom defaults; moved flag only if literally true | 8     | R             | Storage format + repair logic.                                             |
| hands out copies                                                                                                                    | 1     | R (uncertain) | Cache-aliasing guard; low value but cheap.                                 |
| writes valid JSON to disk                                                                                                           | 1     | C             | The persist+reload test already re-reads from disk through a new instance. |
| MIN floor with custom defaults                                                                                                      | 1     | C             | Same floor test as test 3 with another literal; table-ise.                 |

### windows/panel-window.test.ts (102)

| test                                                                                                                                | decls | mark          | evidence                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "are the sizes the panel ships with"                                                                                                | 1     | R (uncertain) | Pure copied constants (580x620, 360x320, 12). Pattern says D, but it pins a shipped default; weakest test in the file. If the settings/flow docs state the sizes, keep. |
| dockPanelBounds x8 (right/left rail, slim->expanded, narrow screen, min width, vertical clamp, never taller, second display origin) | 8     | R             | Pure geometry with exact numeric expectations.                                                                                                                          |

### models/disk-space.test.ts (111)

| test                                                            | decls | mark | evidence                                                                                                                                                     |
| --------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| downloadMargin x3, requiredDiskSpaceBytes x3, checkDiskSpace x4 | 10    | R    | Boundary math (exact-byte fit, one byte short, partial credit, never-negative). Failure: download starts then fails for lack of space, or blocks needlessly. |

### observability/redact.test.ts (111)

| test                              | decls | mark | evidence                                                                                                                                                          |
| --------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| redactFields x9, redactMessage x3 | 12    | R    | Privacy/security: no user content, home paths, API keys (Google, Anthropic) leak into logs. Strong assertions (`JSON.stringify(out)` not containing secret text). |

### observability/log.test.ts (127)

| test                                                                                                          | decls | mark          | evidence                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ----- | ------------- | -------------------------------------------------------------------------------------------------- |
| builds record; level gate (records); redaction through sinks; throwing sink isolated; fan-out; dedupe by name | 6     | R             | Logger contract.                                                                                   |
| "never calls a sink below the level"                                                                          | 1     | C             | Same level-gate assertion as the previous test (records length 0), only a spy instead of an array. |
| logError x3                                                                                                   | 3     | R             | Error record shape and cap.                                                                        |
| startTimer rounded elapsed                                                                                    | 1     | R (uncertain) | `>=10` after a 12 ms timer; trivial, slight timer-jitter risk.                                     |

### observability/file-sink.test.ts (130)

| test                                                                                                               | decls | mark | evidence                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| names the file by date                                                                                             | 1     | F    | Regex `desktop-\d{4}-\d{2}-\d{2}.jsonl` is satisfied by any date. Should assert the exact name for a fixed date (`desktop-2026-09-12.jsonl`, avoiding the TZ trap by using local-noon input); `pruneOldLogs` depends on this format. |
| JSON line per record after flush; appends; drop oldest + count; never throws; circular reference; flush on dispose | 6     | R    | Real fs; resilience contract.                                                                                                                                                                                                        |
| pruneOldLogs x2                                                                                                    | 2     | R    | Retention policy.                                                                                                                                                                                                                    |

### shortcuts/global-shortcuts.test.ts (137)

| test                                                  | decls | mark          | evidence                                                                                                                                                                                              |
| ----------------------------------------------------- | ----- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| registers every action's accelerator with its handler | 1     | E             | Mocked `globalShortcut.register` records what the code told it; mock proves wiring only. E2E: shortcuts (scenario 1): `electronApp.evaluate(({globalShortcut}) => globalShortcut.isRegistered(...))`. |
| unregisters everything before re-registering          | 1     | C             | Counts `unregisterAll` calls (change-detector); keep as one assertion inside the E2E/apply test.                                                                                                      |
| false return -> status false per action               | 1     | R             | Real logic (status map).                                                                                                                                                                              |
| thrown error -> false status, no throw                | 1     | R             | Real logic.                                                                                                                                                                                           |
| re-reads getShortcuts() on apply                      | 1     | E             | A rebinding takes effect: Settings rebinding scenario covers it end-to-end.                                                                                                                           |
| unregisterAll() releases without re-registering       | 1     | D             | Pattern: mock pass-through (asserts the mock was called). Retention: none, internal call.                                                                                                             |
| getStatus() returns a copy                            | 1     | R (uncertain) | Defensive-copy guard, low value.                                                                                                                                                                      |

### permissions/permissions.test.ts (155)

| test                                                                                                                                                                | decls | mark | evidence                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------- |
| checkPermissions reads both kinds on macOS                                                                                                                          | 1     | C    | Wiring-only; `checkAllPermissions` is already covered in permission-status.test.ts.                      |
| requestPermission x7 (granted no-op, mic prompt, mic denied -> deep link, screen nudge via desktopCapturer, win mic ms-settings, win screen no-op, error swallowed) | 7     | R    | Real branching on platform x state; exact deep-link URLs are the contract. Cannot be e2e'd (OS prompts). |
| openSystemSettings x2                                                                                                                                               | 2     | R    | Same.                                                                                                    |

### transcription/parakeet-download.test.ts (168)

| test                                                                                                                                                      | decls | mark | evidence                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| installs all files w/o staging; checksum failure installs nothing; resume only missing; staged bytes (verified, partial); cancel; replaces incomplete dir | 7     | R    | Real fs with computed digests; atomicity guarantee ("never a partial checkpoint in the dir the engine reads"). Cannot be e2e'd without a network fixture. |

### transcription/engines.test.ts (175)

| test                                                                              | decls | mark          | evidence                                                                                                     |
| --------------------------------------------------------------------------------- | ----- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| one engine per mode tagged with its mode                                          | 1     | R (uncertain) | Registry identity check; mild change-detector but guards a mis-wired mode.                                   |
| refuses unimplemented mode                                                        | 1     | R             | No silent fallback to a local engine.                                                                        |
| installed: false until all files; false for unimplemented; needs every model file | 3     | R             | Half-installed model decodes noise (ADR-0022).                                                               |
| missing-runtime instructions x2                                                   | 2     | R             | User-facing guidance split: download vs setup script.                                                        |
| orphan cleanup identity x4                                                        | 4     | R             | Safety (never kill a reused PID); process table is injected, so nothing is mocked that implements behaviour. |

### ipc/transcription.ipc.test.ts (195)

| test                                                    | decls | mark | evidence                                                                                                                                                                   |
| ------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| routes submit/get-state/report/retry and broadcasts     | 1     | E    | Fake service + mocked ipcMain: proves wiring only. The live replay journey covers submit, state broadcast and retry. E2E: transcription replay + engine kill (scenario 2). |
| requestFlush / awaitFlushComplete correlation + timeout | 1     | R    | Real correlation logic (ignores other request ids, null on timeout).                                                                                                       |
| rejects malformed flush-complete; serves fixtures       | 1     | R    | Boundary validation. (The fixtures half is pass-through, keep as is.)                                                                                                      |
| rejects malformed capture-state                         | 1     | R    | IPC boundary validation, closed set of channel health.                                                                                                                     |

### ipc/transcription-model.ipc.test.ts (204)

| test                                                                                                                                                           | decls | mark | evidence                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| model state x3                                                                                                                                                 | 3     | R    | Real fs + injected statfs; onDisk/engineReady/diskCheck derivation.                                                                                                                               |
| download dir + progress broadcast; onInstalled only after done; refuse unknown id (path safety); refuse over installed; refuse second; refuse low disk; cancel | 7     | R    | Guard state machine and "an IPC argument never becomes a path". Fake download is a controllable deferred, not an implementation of the asserted behaviour. Optional e2e complement in scenario 3. |

### observability/install.test.ts (212)

| test                                                                                | decls | mark | evidence                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| resolveLogLevel                                                                     | 1     | R    | Config rule.                                                                                                                                                              |
| logs dir + app.started; idempotent install; no extra uncaughtException listener     | 3     | R    | Real fs + process listener count; macOS activate regression.                                                                                                              |
| before-quit x3 (flush then quit; re-quit on later turn not microtask; bounded wait) | 3     | R    | Documented regression (nested Browser::Quit left the app windowless but alive). Uses a fake `App`; the microtask/setImmediate distinction cannot be seen from Playwright. |

### transcription/model-download.test.ts (278)

| test                                                                                                                                                                                                                                             | decls | mark | evidence                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| download+verify+rename; resume with range; server ignores range; corrupt body; cancel keeps partial; progress; transport error; stall watchdog; full-size partial hashed w/o request; corrupt full-size partial restarts; 416; oversize partial; | 12    | R    | Real local HTTP server; byte-exact assertions on the Range protocol and on disk state.                                                                                                         |
| does not time out a transfer that keeps sending                                                                                                                                                                                                  | 1     | F    | Vacuous: the 64-byte body finishes in a few ms, so it passes even if the watchdog never reset. Should stream several chunks spaced over more than `stallTimeoutMs` in total and assert `done`. |

### reasoning/local-reasoning.test.ts (188)

| test                                                                                                                                                                                                                        | decls | mark | evidence                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| catalog model + context + release child; active model id only while owning slot; queued cancel w/o overtaking; reap on early return; abort loading on shutdown; startup failure releases queue; friendly not-verified error | 7     | R    | Slot/queue ownership state machine with deferred control. The real path is also covered by `e2e/local-reasoning.spec.ts`; these cover cancellation orderings e2e cannot reach. |

### reasoning/llama-process.test.ts (382)

| test                                                                                                                                                                                                            | decls | mark | evidence                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| start x11 (health+record; body release; stop; cancel reaps; readiness timeout; early exit; spawn failure; connection-refused polling; argv pins `--reasoning off`/`--no-webui`/`-c`; omits `-c`; bounded probe) | 11    | R    | Real fake-server child process. The argv pin is a change-detector but justified (one dropped flag returns empty answers).                      |
| cleanupOrphanedLlamaServer x5                                                                                                                                                                                   | 5     | R    | PID-reuse and race safety. Structurally parallels `engines.test.ts` orphan tests; consolidation is a production-code question, not a test one. |

### reasoning/local-provider.test.ts (442)

| test                                                                                                                                                                                                      | decls | mark | evidence                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| stream; think-tag guard x5; length finish; transport failure; non-200 (+ body release); in-stream error; CRLF + unterminated chunk; abort; image refused; absent-from-catalog refused; vision passthrough | 16    | R    | Real local HTTP server; SSE parsing and the "never answer without the image" guard; strong exact `toEqual` event lists. |
| "never calls llama-server at all when refusing an image"                                                                                                                                                  | 1     | C    | Merge with "refuses an ask carrying an image" (one request, assert error + no text-delta + server not called).          |

### windows/rail-controller.test.ts (476)

| test                                                                                            | decls | mark | evidence                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| swap x6, expanded placement x2, seating, panel follow, drag x4, panel-following x6, displays x3 | 23    | R    | Window geometry state machine with fake windows/screen/clock; exact bounds. Multi-display plug/unplug cannot be reproduced in Playwright.                                      |
| "never moves the rail because the screenshot display changed"                                   | 1     | F    | Name promises a capture-display change but the body just calls `apply()` twice; that is an idempotency check. Rename to "apply() is idempotent" or feed a real display change. |

### session/session-manager.test.ts (1,240)

| test                                                                                                                                                                                                                        | decls | mark | evidence                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sessionSettingsFrom copies both model ids                                                                                                                                                                                   | 1     | R    | A dropped field silently un-freezes session settings.                                                                                                     |
| resolveEffectiveReasoningMode x2                                                                                                                                                                                            | 2     | C    | Same rule as "buildAskProviderResolver prefers live session"; make table-driven under the resolver suite.                                                 |
| readStoredSessionSettings x5                                                                                                                                                                                                | 5     | R    | Real `session.json`, migration (retired whisper mode), corrupt/missing.                                                                                   |
| buildDigestProviderResolver: own recorded mode                                                                                                                                                                              | 1     | C    | Superset covered by the manual-retry test below (real files + real manager).                                                                              |
| digest fallback to global; recap alone; ask prefers live; ask passes local model; manual digest retry for A while B is live                                                                                                 | 5     | R    | Strong; the last is a genuine multi-component integration on real disk. Recap test is plumbing but states a rule.                                         |
| wiring: no session before start                                                                                                                                                                                             | 1     | C    | Initial state; fold into the startSession test.                                                                                                           |
| wiring: startSession creates folder; refuses second; eventLog append/readAll; bindCurrentSession ADR-0033; append throws without session; readAll empty; closeSession null; closeSession endedAt; settings stored; defaults | 10    | R    | Real fs. Some of these are integration, but real-fs and cheap; the e2e session journey (scenario 3) overlaps in spirit and does not replace them.         |
| close instant when digest never resolves; abortDigests; onDigestStarted                                                                                                                                                     | 3     | R    | Core exit criterion D24.                                                                                                                                  |
| onDigestFinished with outcome                                                                                                                                                                                               | 1     | R    |                                                                                                                                                           |
| resumePendingDigests x3                                                                                                                                                                                                     | 3     | R    | Resume-on-launch and no double charging. Uses `await Promise.resolve()` x2 for synchronisation: brittle if the implementation adds an await (flake risk). |
| generateDigest x4                                                                                                                                                                                                           | 4     | R    | Attempt-count semantics (reset vs not).                                                                                                                   |
| redigestFailedSessions x5                                                                                                                                                                                                   | 5     | R    | Ordering, serial execution, abort, vanished session.                                                                                                      |
| resummarize x2                                                                                                                                                                                                              | 2     | R    |                                                                                                                                                           |
| last attempt never reset / interrupted settled                                                                                                                                                                              | 2     | R    |                                                                                                                                                           |

Hygiene: describe names cite deleted review files (`task-5-review.md`, `task-5-rereview-2.md`, "N1", "I2"); rename to the behaviour.

### transcription/transcription-service.test.ts (1,472)

| test                                                                                                                                                                                                                                                                        | decls | mark | evidence                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lifecycle: start/ready, runtime missing, stop invalidates, exit with no restart, stop awaitChild, ignores own exit                                                                                                                                                          | 6     | R    | State machine with injected port/handle/clock; races (quit during child load) are not reachable from e2e.                                                                           |
| lifecycle: "logs the engine and model once ready"                                                                                                                                                                                                                           | 1     | R    | Log contract; fixture model id is a retired whisper id (cosmetic).                                                                                                                  |
| lifecycle: "hands the located Silero VAD model to whisper-server"                                                                                                                                                                                                           | 1     | D    | Pattern: stale/dead seam plus mock pass-through. The only engine (`engines.ts:60`) always returns `vadModelPath: null`; whisper is retired (ADR-0025). Retention: no live contract. |
| observability x6                                                                                                                                                                                                                                                            | 6     | R    | Log events with privacy (no text).                                                                                                                                                  |
| health (ADR-0035) x12                                                                                                                                                                                                                                                       | 12    | R    | Health state table, decay at 60 s, 3 s watchdog; fake clock.                                                                                                                        |
| model selection x3                                                                                                                                                                                                                                                          | 3     | R    | Read-at-start semantics.                                                                                                                                                            |
| queue: FIFO+event fields; invalid submissions (6 reasons + duplicate); drop-oldest; echo flag; overlapping system first; FIFO when no overlap; stale session discard; hallucination settles; 3 failures restart                                                             | 9     | R    | Core pipeline logic.                                                                                                                                                                |
| queue: "one-second utterance closed 560 ms later passes duration validation"                                                                                                                                                                                                | 1     | C    | Boundary row of the invalid-submission table.                                                                                                                                       |
| waitForSettled x6                                                                                                                                                                                                                                                           | 6     | R    | Barrier semantics incl. partial timeouts and abort.                                                                                                                                 |
| supervision x13 (restart keeps queue; socket error before exit; still drops live decode failure; second crash drops; 4th restart in 5 min; window forgets; decode deadline; wedge kill; deadline formula; retry; model-missing retry; Ask waiter survives; stop in backoff) | 13    | R    | Crash-recovery behaviour with exact counts.                                                                                                                                         |
| gap events x7                                                                                                                                                                                                                                                               | 7     | R    | ADR-0037 durable transcript gaps; exact event shapes.                                                                                                                               |
| drain x3                                                                                                                                                                                                                                                                    | 3     | R    |                                                                                                                                                                                     |

Note: grep gives 67 declarations; my group tally sums to 68, so one group is off by one. The mark totals use 67 (R 65, C 1, D 1).

## Summary

| mark             | decls | approx test lines                      | note                                                                           |
| ---------------- | ----- | -------------------------------------- | ------------------------------------------------------------------------------ |
| R retain         | 344   | ~6,400 (incl. shared helpers/fixtures) | 2 are flagged "uncertain/low value" (panel constants, defensive-copy tests)    |
| C consolidate    | 23    | ~300                                   | mostly table-driven merges inside the same file                                |
| F fix            | 3     | ~21                                    | file-sink name regex, model-download no-timeout, rail-controller display test  |
| E migrate to e2e | 4     | ~70                                    | global-shortcuts x2, transcription.ipc routing, replay WAV decode              |
| D delete         | 3     | ~52                                    | load-renderer acceptance marker, unregisterAll pass-through, stale VAD handoff |
| total            | 377   | 7,223 file lines                       |                                                                                |

## Proposed e2e scenarios

1. Shortcuts: defaults register, rebinding takes effect (absorbs global-shortcuts rows 1 and 5; also lets C row 2 be dropped).
   - Assert: after launch `electronApp.evaluate(({globalShortcut}) => ...isRegistered("CommandOrControl+\\"))` (and Return, Shift+Return) is true; change a binding in Settings, then the old accelerator is not registered and the new one is; a conflicting accelerator shows the "not available" status.
   - Needs: seeded userData with `hasCompletedOnboarding`, real settings UI; CI runner where global shortcuts can register (macOS runner; keep it skip-guarded elsewhere).
2. Transcription replay incl. engine crash and retry (extend `e2e/transcription-replay.spec.ts`; absorbs transcription.ipc routing row and replay-fixtures decode row).
   - Assert: fixture audio yields a THEM bubble (exists today); health goes starting -> live; `kill -9` the sherpa child pid (from `userData/runtimes/*.json` record) and health goes recovering -> live with no lost segment; a wrong-format WAV via the env var is rejected at launch with a clear error.
   - Needs: existing fixture, installed runtime (`runtimes:setup`), access to the engine record file.
3. Session journey with a fake Gemini server (complements session-manager; absorbs no row, since those are R on real fs): start session -> replay audio -> Ask -> Close -> History shows summary; kill app between close and digest, relaunch, digest resumes once and is not double-charged.
   - Needs: fake Gemini HTTP server and an env/base-URL override in the provider; seeded profile; fixture audio.
4. Model download from Home (complements transcription-model.ipc; absorbs no row): progress bar, cancel keeps partial, resume, low-disk refusal, install revives a `down/model-missing` session.
   - Needs: catalog base-URL override pointing at a local server with a tiny checkpoint and matching digests; statfs override or a quota'd temp volume.
5. Window layout persists across restart (complements rail-controller/overlay-window-state, absorbs none): drag rail to left edge, relaunch, bounds restored via `BrowserWindow.getAllWindows()[i].getBounds()`.
   - Needs: seeded `rail-placement.json` or a real drag via `page.mouse`; single display only (multi-display stays unit-level).

Honest yield: only 4 declarations in this shard genuinely migrate; scenarios 3-5 are worth building for confidence but do not let you delete unit tests here.

## Defects and suspicious tests

- Dead seam: `transcription-service.test.ts` "hands the located Silero VAD model to whisper-server" (and the service's own `vadModelPath` plumbing) refers to a retired whisper path; production never sets it non-null. Fixture strings elsewhere still say `large-v3-turbo` and `whisper-server` while the engine is `local-parakeet`.
- Vacuous: `model-download` "does not time out a transfer that keeps sending" (64 bytes, instant) and `file-sink` "names the file by date" (regex only). `rail-controller` "never moves the rail because the screenshot display changed" does not exercise a display change.
- Misleading title: `content-protection-gate` test 1 ("override or not") never sets the override.
- Flake risks (not observed failing; nothing was run): `sherpa-process` spacing test (>=245 ms against a 250 ms pause), `log` startTimer (12 ms timer vs `>=10`), `model-download` 30 ms sleep before abort, `session-manager` resume/generate tests that wait with two bare `await Promise.resolve()`, `transcription-service` real-timer `flush()` waits and 5-60 ms real backoffs, `permissions.test.ts` mutates `process.platform` globally (restored in `afterEach`).
- No test here appears to guard an open live defect or to be currently failing; I found no assertion that contradicts the production code I read.
- Hygiene: session-manager describe names reference deleted review documents.

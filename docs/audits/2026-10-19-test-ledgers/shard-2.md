# Test ledger, shard 2 (apps/desktop/src/main: ai, capture, checklist, infrastructure, ipc)

32 files, 7,255 lines, 322 test declarations (it.each / loops counted as one declaration per `it`). Read in full; production code skimmed where needed. I did NOT run the suite (read-only constraint), so "suspect fails" below are from reading, not from execution.

Marks: R retain unit, F fix, C consolidate, E migrate to e2e, D delete.

Headline: this shard is almost entirely main-process logic (validation, stores, state machines, privacy gates) with a real filesystem and only `electron` mocked. It is mostly high value at unit level. Only about 7% of declarations are e2e candidates, and only 2 are junk. The real savings here are consolidation (about 24%) and boilerplate removal, not deletion.

## Summary

| mark  | declarations | approx test lines                 |
| ----- | ------------ | --------------------------------- |
| R     | 218          | 4,400                             |
| F     | 3            | 130                               |
| C     | 77           | 1,150                             |
| E     | 22           | 400                               |
| D     | 2            | 10                                |
| total | 322          | ~6,100 (rest is fixtures/helpers) |

Line counts are approximate (per-row estimates). Uncertain items are marked R and labelled "uncertain".

Columns: test | decls | lines (approx) | mark | evidence.

## apps/desktop/src/main/infrastructure/pinned-user-data.test.ts (22 lines)

| test                                       | decls | lines | mark | evidence                                                                                                                              |
| ------------------------------------------ | ----- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| pins userData under fixed 'desktop' name   | 1     | 5     | R    | Storage-location contract: a regression orphans every session/profile/credential on disk.                                             |
| resolves against any appData path          | 1     | 3     | C    | Same function, second literal; merge into the first as it.each.                                                                       |
| does not override explicit --user-data-dir | 1     | 3     | R    | Every e2e suite depends on it; failure would make e2e write to real user data.                                                        |
| PINNED_USER_DATA_DIR_NAME === "desktop"    | 1     | 3     | R    | Copied constant, but it is the on-disk location contract (data-loss on change). Uncertain; borderline D, kept because of storage bar. |

## apps/desktop/src/main/ipc/power-events.test.ts (25)

| test                                       | decls | lines | mark | evidence                                                                                      |
| ------------------------------------------ | ----- | ----- | ---- | --------------------------------------------------------------------------------------------- |
| suspend at once, resume after settle delay | 1     | 20    | R    | Ordering/timing contract with injected timer; real sleep/wake cannot be driven by Playwright. |

## apps/desktop/src/main/ipc/main-window.ipc.test.ts (35)

| test                      | decls | lines | mark | evidence                                                                              |
| ------------------------- | ----- | ----- | ---- | ------------------------------------------------------------------------------------- |
| applies a valid mode      | 1     | 5     | C    | Happy-path forwarding mock; fold into the validation test as it.each (valid/invalid). |
| rejects non-mode payloads | 1     | 8     | R    | IPC input validation (renderer is untrusted); trips if the validator is removed.      |

## apps/desktop/src/main/capture/display-sources.test.ts (38)

| matchScreenSource (homogeneous, 4) | 4 | 30 | R | Pure selection logic incl. the Electron string/number display_id trap and disconnected-monitor fallback. |

## apps/desktop/src/main/capture/session-display.test.ts (41)

| session display (homogeneous, 5) | 5 | 32 | R | Precedence state machine (widget pick > session-frozen > settings). Test 4 is a regression for a live bug (2026-10-19, wrong monitor captured). Cheap and precise. |

## apps/desktop/src/main/capture/display-info.test.ts (43)

| displayName | 2 | 8 | R | Pure label fallback. |
| toCaptureDisplayOption: full shape | 1 | 14 | R | Mapping from Electron Display to rail option (id as string, primary flag). |
| toCaptureDisplayOption: id string + primary | 1 | 6 | C | Overlaps the full-shape toEqual; fold into it. |

## apps/desktop/src/main/capture/system-audio-strategy.test.ts (55)

| resolveSystemAudioStrategy | 3 (it.each = 4 rows) | 14 | R | Platform strategy table; wrong strategy = silent loss of system audio. Not e2e-able cross-platform. |
| resolveDisabledChromiumFeatures | 2 | 10 | R | ADR-0011 behaviour (Screen Recording permission path). |
| mergeDisableFeaturesSwitch | 4 | 18 | R | Pure string merge; never clobber an existing switch. |

## apps/desktop/src/main/infrastructure/quit-with-dev-parent.test.ts (71)

| quitWithDevParent (homogeneous, 4) | 4 | 45 | R | Process-lifecycle state machine with injected timers/signals; orphan Electron on dev is the failure. Not reachable via Playwright. |

## apps/desktop/src/main/ipc/session-window.ipc.test.ts (72)

| hands a valid layout to onLayout | 1 | 8 | C | Forwarding mock; merge with the rejection test as table. |
| rejects a non-layout payload | 1 | 10 | R | IPC validation. |
| answers which edge the rail is on, read live | 1 | 9 | E | Wiring of a getter; E2E: session rail - switch rail edge and the widget/popover follow. |
| broadcasts an edge change | 1 | 8 | E | Mock passes channel+payload through (mock implements the assertion). Absorbed by the rail-edge scenario. |

## apps/desktop/src/main/ai/verify-openai-key.test.ts (92)

(see cross-provider note after verify-gemini/anthropic)
| verifyOpenaiKey ok / no answer / refused | 3 | 38 | C | Same three cases exist for Anthropic and Gemini with a different stub adapter; one table-driven suite over a shared "verify" core. Behaviour itself is real (stream parsing). |
| verifyOpenaiKeyChain: Luna failure is a warning | 1 | 10 | R | Fallback-chain contract (spec 2026-10-13 D11), OpenAI-specific. |
| chain: default fails -> fail | 1 | 8 | R | Same contract. |

## apps/desktop/src/main/ipc/credentials.ipc.test.ts (94)

| no key stored: no call, no client | 1 | 11 | R | Guard contract; client never built. |
| decrypted key to factory, outcome reported, key never returned | 1 | 20 | R | Security: key must not travel back over IPC. Real store, only the SDK faked. Also asserts both chain models tried. |
| Google message verbatim on refusal | 1 | 14 | C | Duplicate of verify-gemini-key refusal case; also E candidate: E2E settings - enter bad Gemini key shows Google error (needs fake Gemini server). |

## apps/desktop/src/main/ipc/account.ipc.test.ts (102)

| routes each channel to the service | 1 | 20 | E | Mock service; asserts toHaveBeenCalled. Change-detector. E2E: account - simulated sign-in/out/demo flow. |
| broadcasts account:changed to every window | 1 | 6 | E | Same scenario. |
| rejects unknown web target / demo outcome | 1 | 8 | R | Security: openWeb must not open arbitrary URL ("https://evil.example"). |
| rejects demo when not simulated | 1 | 6 | R | Security/guard: demo escape hatch must be off in real mode. |

## apps/desktop/src/main/ipc/checklist.ipc.test.ts (102)

| get snapshot, no broadcast | 1 | 8 | E | Store is a vi.fn; asserts what the mock returns. E2E: checklist toggle/add in panel. |
| get unknown session -> null | 1 | 4 | E | idem |
| toggle -> store, snapshot, broadcast | 1 | 14 | E | idem |
| add -> store, broadcast | 1 | 6 | E | idem |
| no broadcast for missing session | 1 | 6 | E | idem (low value; could be R if kept as 1 table) |
| it.each malformed payload (9 rows) | 1 | 22 | R | Path-traversal ids ("../../etc", "a/b") rejected before store: security. |

## apps/desktop/src/main/ipc/rail-popover.ipc.test.ts (108)

| opens a menu, answers whether it opened | 1 | 14 | E | open is vi.fn returning false; asserts the mock. E2E: rail - open display menu. |
| rejects malformed open | 1 | 11 | R | IPC validation. |
| rejects malformed update, forwards valid | 1 | 9 | R | IPC validation. |
| only escape accepted as close reason | 1 | 11 | R | Trust boundary: renderer limited to two reasons. |
| validates selection and height | 1 | 16 | R | Validation (NaN, empty id). |
| reads state and opens Sound settings | 1 | 10 | E | Getter/forward wiring through mocks. |

## apps/desktop/src/main/ipc/panel.ipc.test.ts (124)

| collapse channel -> collapse() | 1 | 8 | E | Forwarding mock. E2E: panel collapse/return-to-rail/show tab. |
| collapses nothing merely by being registered | 1 | 6 | D | Pattern: negative tautology (mock never called because nothing calls it). Retention: no contract. |
| visibility read live | 1 | 10 | C | Three "getter read live" tests (visibility, moved) -> one table. |
| broadcasts visibility | 1 | 7 | E | Mock passthrough of (channel,payload). |
| moved read live | 1 | 10 | C | See above. |
| broadcasts moved | 1 | 5 | E | idem |
| returns to rail | 1 | 7 | E | idem |
| showTab validation | 1 | 12 | R | Validation of tab enum. |
| remembers tab, broadcasts only on change, rejects bad | 1 | 17 | R | Small state machine (dedupe broadcast) + validation. |

## apps/desktop/src/main/ipc/context-preparation.test.ts (127)

| no run -> never a bare complete transcript | 1 | 14 | R | Regression for a real bug (dead run read as complete). |
| health after barrier on live run | 1 | 13 | R | Ask-correctness contract (flush then wait). |
| skip flush when no input live, still wait accepted | 1 | 15 | R | Same decision table. |
| no flush for down run | 1 | 9 | C | Row of the same decision table. |
| skip flush when all inputs lost | 1 | 8 | C | idem; make one it.each over (state, channels) -> flush? |
| asks a not-yet-reporting capture | 1 | 7 | C | idem |

## apps/desktop/src/main/ipc/log.ipc.test.ts (135)

| accepts well-formed record, stamps origin from sender | 1 | 14 | R | Trust boundary: origin comes from the window, not the payload. |
| drops malformed record, counts | 1 | 14 | R | Validation; counter is observable. |
| err.stack not a string must not throw | 1 | 17 | R | Regression for real crash inside the ipcMain listener. |
| caps very long event | 1 | 14 | R | Size bound (log-injection/flood). Assertion loose (< 5000) but valid. |
| drops record from unmapped WebContents | 1 | 12 | R | Trust boundary. |
| replaces rather than stacks listener on re-register | 1 | 10 | R | Uncertain: guards double-registration; asserts a call to mocked removeAllListeners (partly implementation), but the behavioural second half is real. |

## apps/desktop/src/main/ipc/settings.ipc.test.ts (137)

| persists a known field and returns it | 1 | 12 | C | Subsumed by the round-trip-every-field test (same path, one field). |
| unknown field dropped, rest untouched | 1 | 12 | R | Allow-list security gate; real store. |
| known field with invalid value throws, nothing persisted | 1 | 12 | R | Validation contract; real store. |
| round-trips every SETTINGS_PATCH_FIELDS field | 1 | 40 | R | Closes a real past bug (field forgotten in allow-list); type-checked exhaustive table. Real handler + real SettingsStore. E2E "settings persist across restart" would additionally cover the renderer but cannot replace this exhaustive check. |

## apps/desktop/src/main/ai/verify-anthropic-key.test.ts (139)

| ok, one small call, request shape (max_tokens, effort low) | 1 | 20 | R | Real @tanstack adapter over fake Messages client; request params control cost of a key test. |
| reply cut off after text counts as working | 1 | 8 | R | Stop-reason parsing; Anthropic-specific. |
| max_tokens before any text -> "ran out of room" | 1 | 10 | R | Real past defect (thinking ate the room). |
| end_turn with no text -> not ok | 1 | 8 | C | Weak (`ok === false` only); same case as OpenAI "no answer" and Gemini "no visible text". Also F: should assert the message, as OpenAI/Gemini do. |
| ceiling is 1024 tokens | 1 | 3 | D | Copied constant (tautological `X === 1024`). Retention: the request-shape test already asserts max_tokens equals the constant; the number itself is not a public contract. |
| refused key shows Anthropic's message | 1 | 18 | C | Same as OpenAI/Gemini refusal cases; table-driven shared suite. |
| chain: Sonnet+Haiku, failing Haiku = warning | 1 | 24 | R | Fallback chain contract (D11). |

## apps/desktop/src/main/ai/verify-gemini-key.test.ts (163)

| ok names model | 1 | 5 | C | Same case in OpenAI/Anthropic suites. |
| no visible text -> not ok w/ message | 1 | 6 | C | idem. |
| thinking text is not an answer | 1 | 8 | R | Gemini-specific part flag; but F: asserts only `ok===false`, should assert the message. |
| MAX_TOKENS before text -> ran out of room | 1 | 9 | R | Gemini-specific. |
| open fails -> Google message | 1 | 8 | C | idem refusal case. |
| failure while reading stream | 1 | 10 | R | Distinct path (mid-stream throw). |
| timeout when opening / reading stalls (for-loop, 2 decls) | 2 | 28 | R | Timeout+abort contract with fake timers; also pins maxOutputTokens 1024 and thinkingLevel low (change-detector part, minor). |
| chain: tests every model, lists them | 1 | 10 | R | Chain contract incl. model order. |
| chain: failing fallback = warning | 1 | 12 | C | Dup of OpenAI/Anthropic chain case. |
| chain: default fails -> its message | 1 | 10 | C | Dup of OpenAI chain case. |

## apps/desktop/src/main/ipc/meetings.ipc.test.ts (174)

Real overlay-core session-store on a temp dir; only electron is mocked.
| F3 refuses batch containing active session, deletes nothing | 1 | 14 | R | Data-safety: never delete the live call. |
| F3 deletes exactly the given inactive sessions and announces | 1 | 13 | R | Delete contract + broadcast. |
| F4 traversal-shaped session ids (6 rows) | 1 | 9 | R | Path traversal security. |
| F4 traversal-shaped thread slugs (5 rows) | 1 | 9 | R | idem. |
| F4 non-array/empty/non-string shapes | 1 | 8 | R | Validation. |
| create/list/rename keeps slug, broadcasts | 1 | 14 | R | Uncertain (E candidate: E2E history - create thread, rename it). Real store, so unit is credible. |
| assign moves meetingSlug, null unassigns | 1 | 14 | R | Uncertain; same note. |
| assign to nonexistent thread changes nothing | 1 | 9 | R | Data integrity. |
| deleting a thread keeps call folders and unassigns | 1 | 14 | R | Data-safety: threads delete must not delete calls. |

## apps/desktop/src/main/checklist/session-checklist-store.test.ts (225)

Real overlay-core stores on a temp dir; no mocks. Homogeneous high-quality store suite.
| seeds from profile, none done | 1 | 9 | R | Seeding contract. |
| null for nonexistent session (get/toggle/add) | 1 | 5 | R | Absent-session contract relied on by IPC. |
| empty list for profile with no checklist | 1 | 5 | R | |
| toggle in place, no reorder | 1 | 10 | R | |
| unknown item id leaves list alone | 1 | 5 | R | |
| add appends trimmed with s- id | 1 | 12 | R | Id format is persisted. |
| blank ignored, long capped | 1 | 8 | R | Bound. |
| refuses to grow past cap | 1 | 6 | R | Bound. |
| ids stable across fresh store (restart) | 1 | 14 | R | Persistence format; this is the unit-level "survives restart". |
| does not re-seed after profile edit | 1 | 12 | R | Semantic contract. |
| never writes back to the profile | 1 | 9 | R | Data safety. |
| duplicate-text lines get distinct ids | 1 | 14 | R | |
| concurrent toggles/adds lose nothing | 1 | 12 | R | Write-lock behaviour; real race. |
| non-JSON file -> re-seed and rewrite | 1 | 11 | R | Corruption recovery. |
| partly corrupt file keeps valid items | 1 | 22 | R | Migration/sanitize contract. |
| sanitizeChecklistFile rejects non-v1 | 1 | 6 | C | Same function as the partial-corruption test; fold in as rows. |
| sanitizeChecklistFile accepts empty | 1 | 3 | C | idem. |

## apps/desktop/src/main/ipc/ask-cutoff.ipc.test.ts (232)

Broker with fake timers and a fake capture-owner window; the logic under test (request ids, deadline, pending cleanup) is real.
| brokers owner's cutoff to asker | 1 | 14 | R | Request/reply correlation. |
| each request has own id | 1 | 14 | R | Prevents cross-answering. |
| owner's own null returned immediately (no timer spent) | 1 | 22 | R | Timing is the assertion (paused-capture Ask must not stall). |
| still waiting 1ms short of limit | 1 | 17 | R | Counterpart boundary. |
| null, asks nobody, when no owner | 1 | 5 | C | Two rows of one table with next. |
| null, asks nobody, when no session | 1 | 7 | C | |
| null rather than hang when owner never answers; no leak | 1 | 20 | R | Ask must reach the model; leak check. |
| late cutoff dropped | 1 | 22 | R | |
| invalid reply refused | 1 | 9 | R | Validation. |

## apps/desktop/src/main/ipc/thread.ipc.test.ts (248)

Mocks: electron, captureScreenshot, in-memory event log; real fs for screenshot files.
| get-events returns whatever the log holds | 1 | 10 | E | Pass-through of a fake log (mock implements the asserted behaviour). E2E: live session - thread shows events. |
| capture-screenshot saves PNG, relative imageRef, event appended, 2 broadcasts | 1 | 28 | R | Storage-format contract (relative `screenshots/` ref, never a data URL) and event/broadcast ordering. Uncertain whether Playwright can drive desktopCapturer on CI. |
| capture-screenshot-for-ask: attachment, no standalone event | 1 | 20 | R | Contract. |
| capture failure logs fields and err.message and rethrows | 1 | 24 | F | Asserts the literal log `fn` string "thread.ipc:capture.failed" (change-detector). Keep rethrow + err.message-survives-redaction; drop the fn string. |
| no screen source -> null, nothing appended | 1 | 13 | R | |
| get-screenshot rejects non-string | 1 | 8 | R | Validation. |
| get-screenshot round-trip to data URL | 1 | 15 | R | Storage format. |
| no active session: capture null, captureScreenshot not called | 1 | 12 | R | Phase 9 contract. |
| no active session: get-screenshot null | 1 | 8 | C | Fold with previous as table of "no session" answers. |
| appendAndBroadcast appends and broadcasts one event | 1 | 12 | E | Passes through a fake log and fake window; E2E: fake audio -> transcript line appears in thread (this seam is what engine uses). |

## apps/desktop/src/main/ipc/profiles.ipc.test.ts (321)

Real overlay-core profile store on temp dir; only electron mocked. Note: file is mostly real logic through the registered handlers.
| profiles:get rejects non-slug ("../../etc/passwd") | 1 | 3 | R | Path traversal. |
| profiles:get rejects slug with separator | 1 | 3 | C | Same assertion, different literal; one it.each with previous. |
| update-note rejects traversal filename | 1 | 11 | R | Path traversal on write. |
| create rejects non-string name | 1 | 5 | R | Validation. |
| update-document rejects missing unknownFrontmatterLines | 1 | 13 | R | Validation (guards silent loss of unknown frontmatter). |
| hand-named note (with spaces) editable/deletable via listed filename | 1 | 40 | R | Real bug regression; real fs. |
| full round trip create..delete | 1 | 90 | E | Walks the whole profile CRUD through handlers; E2E "profiles: create, rename, add checklist and note, delete" through the real Profiles UI would catch the same breakage plus the renderer. Keep a slim variant only if desired; the specific guards are separate rows. Uncertain. |
| get returns null for unknown slug | 1 | 3 | C | Fold into validation table. |
| revision conflict returns `current`, stale write not applied | 1 | 36 | R | Concurrency/optimistic-lock contract. |
| create collision returns error not throw | 1 | 9 | R | |
| delete refuses without confirmed:true | 1 | 10 | R | Destructive-action guard. |
| lock rejects mutations while a session active | 1 | 21 | R | Phase 8/9 lock seam: data safety during a call. |
| reads never gated by lock | 1 | 5 | R | |

## apps/desktop/src/main/ipc/recap.ipc.test.ts (357)

Real recap-session over fake provider, fake event log, fake windows.
| generate returns recapId, broadcasts progress then done | 1 | 60 | E | Happy path through IPC + recap + fake provider; E2E "recap after ending a call" with fake Gemini would catch the same wiring (and the renderer). recap-session.test.ts owns the logic. Uncertain. |
| second generate while running -> same id, alreadyRunning | 1 | 30 | R | Single-flight contract. |
| generate throws with no active session | 1 | 10 | R | |
| hung provider ends via deadline, frees slot | 1 | 62 | R | Liveness; real deadlines injected. |
| resolve-pending: proceed does not end barrier, cancel does | 1 | 100 | F | The invoke("recap:resolve-pending") is not causally linked to the fake awaitDecision (which returns proceed/cancel on its own), so the title's "forwards a decision" is unproven (the test's own comment concedes forwarding is "covered elsewhere"). The real contract (proceed never ends the barrier, cancel persists nothing) belongs in recap-session.test.ts; here assert only the channel validation/forwarding with a real decisions map (context-preparation). 100 lines for ~2 assertions. |

## apps/desktop/src/main/infrastructure/settings-store.test.ts (375)

Real store on temp file, no mocks. Storage-format/migration: high retention value, but heavy repetition.
| starts from defaults (full DEFAULTS toEqual) | 1 | 4 | R | Default contract (ADR-0018 local-llama defaults). |
| persists update and reloads | 1 | 5 | R | |
| merges partial update | 1 | 6 | R | |
| corrupt file -> defaults | 1 | 5 | R | |
| repairs unknown values field by field | 1 | 15 | R | |
| normalizes region locale | 1 | 5 | R | |
| returns copies | 1 | 10 | R | Cache aliasing. |
| writes valid JSON on disk | 1 | 5 | R | |
| audioMode: persist; invalid -> default | 2 | 12 | C | Redundant with the generic persist/repair tests; one table over (field, valid, invalid, default). |
| captureDisplayId: persist; invalid -> null; default null | 3 | 18 | C | idem; the default row is already in the DEFAULTS toEqual. |
| hasCompletedOnboarding: persist; default false | 2 | 12 | C | idem. |
| setupVersion: default 0; legacy file not marked set up | 2 | 18 | R (default is C) | Legacy-file migration case is the real contract; "default 0" is C. |
| setupVersion: persists; invalid values repaired (it.each 5) | 2 | 20 | R | Validation. |
| shortcuts: persist rebinding | 1 | 8 | C | Generic persist. |
| shortcuts: corrupt value -> that action's default | 1 | 15 | R | Note expectation is self-referential ({...DEFAULTS, togglePanel: DEFAULT.togglePanel}); should assert an unrelated action kept a non-default rebinding. |
| shortcuts: missing/not object -> defaults | 1 | 6 | R | |
| shortcuts: unknown action dropped | 1 | 14 | C | Same as "removed action dropped" below. |
| shortcuts: retired default upgraded, rebinding kept | 1 | 20 | R | Migration. |
| shortcuts: removed action dropped | 1 | 16 | C | See above. |
| retired mode: "reads stored local-whisper as replacement" | 1 | 8 | F | VACUOUS: writes `"local-parakeet"` to the file, never `"local-whisper"`, so migrateTranscriptionMode is not exercised (the test passes with the migration deleted). Should write local-whisper and expect local-parakeet (and a second retired value if any). |
| unknown mode -> default | 1 | 5 | R | |
| localReasoningModelId: persist | 1 | 5 | C | Generic. |
| localReasoningModelId: default when missing | 1 | 3 | C | In DEFAULTS toEqual. |
| localReasoningModelId: accepts unverified entry | 1 | 10 | R | Behaviour is real, but depends on catalog having an unverified entry (it does now: 1 of 5; the test says it becomes pointless otherwise and would fail when all are verified; uncertain fragility). |
| localReasoningModelId: unknown id -> default | 1 | 7 | R | Guards path built from stored id. |
| localReasoningModelId: non-string -> default | 1 | 4 | C | Row of previous. |
| recapReasoningMode: missing -> local-llama | 1 | 5 | C | In DEFAULTS. |
| recapReasoningMode: invalid -> local-llama | 1 | 5 | R | Validation (could be table row). |
| recapReasoningMode: persist | 1 | 5 | C | Generic. |
| microphoneDeviceId: missing -> null | 1 | 5 | C | In DEFAULTS. |
| microphoneDeviceId: alias/invalid -> null (it.each 5) | 1 | 10 | R | Validation; aliases "default"/"communications" rejected on purpose. |
| microphoneDeviceId: persist, clear with null | 1 | 9 | R | |

## apps/desktop/src/main/ipc/llm-models.ipc.test.ts (386)

Real fs under temp userData; fake download and fake statfs injected; electron mocked.
| list: every catalog entry with onDisk | 1 | 16 | R | Real listing against disk. Depends on catalog having an unverified entry (module throws at load otherwise; today: llama-3.1-8b-instruct only). |
| ready:false when weights present but llama-server missing | 1 | 22 | R | Regression for a review defect (P2-d). |
| diskCheck computes requirement for downloadable entry | 1 | 14 | R | Assertion `requiredBytes > bytes` is loose but meaningful (headroom). |
| diskCheck null when on disk | 1 | 10 | C | Row of one table over entry states. |
| diskCheck null when unverified | 1 | 9 | C | idem. |
| diskCheck fits:false when scarce | 1 | 9 | R | |
| download refuses unknown id ("../../etc/passwd") | 1 | 8 | R | Path-traversal. |
| download refuses unverified entry | 1 | 8 | R | Supply-chain guard. |
| never overwrites verified existing file | 1 | 10 | R | |
| refuses model in use | 1 | 8 | R | |
| refuses when disk space short at start; download not called | 1 | 9 | R | |
| downloads into models/llm with pinned HF URL | 1 | 20 | R | Pinned repository/revision URL is a supply-chain contract (though it restates the URL template; uncertain). |
| one download per model, different model concurrent | 1 | 25 | R | Concurrency contract. |
| broadcasts progress to every window | 1 | 20 | E | The fake download calls onProgress and the test checks broadcast got it (mock implements the trigger). E2E "settings: download a local model shows progress" needs a fake Hugging Face server. Low value; uncertain. |
| cancel unknown id | 1 | 7 | C | Same unknown-id check as download; table. |
| cancel aborts in-flight download | 1 | 16 | R | |
| available judges the selected entry | 1 | 18 | R | Regression (selected vs catalog-first). |
| available reads selection fresh each call | 1 | 20 | C | Subsumed by previous if it changes selection between calls. |

## apps/desktop/src/main/ipc/session.ipc.test.ts (389)

Real SessionManager and overlay-core store on temp dirs; electron mocked; digest fake.
| get-current null before start | 1 | 4 | C | Covered by the lifecycle test (start/close). |
| start rejects non-string/empty slug | 1 | 5 | R | Validation. |
| start creates a real session, get-current reflects it, default settings | 1 | 20 | C | Subsumed by "forwards settings and broadcasts" (single start/close lifecycle test). |
| start refuses unimplemented transcription mode, creates nothing | 1 | 25 | R | Owner decision 2026-10-13. |
| close returns instantly with the closed id | 1 | 7 | C | Part of lifecycle test. |
| close null when idle | 1 | 4 | C | Table with the next + onClosing-skipped (all "no active session"). |
| close on idle broadcasts nothing, never fires onClosed | 1 | 9 | C | idem. |
| list-history lists stored sessions | 1 | 8 | E | Passthrough to real store; E2E: history page lists a call after ending one. |
| get-events rejects bad id, reads real events | 1 | 8 | R | |
| generate-digest rejects non-string | 1 | 5 | C | Validation row. |
| generate-digest resets failed and re-attempts | 1 | 25 | R | Retry contract. Uses two `await Promise.resolve()` ticks to wait: timing-fragile (uncertain). |
| redigest-failed queues exactly failed + pending-with-error | 1 | 45 | R | Selection rule. |
| onStarted called with id | 1 | 7 | C | Hook seam; fold into lifecycle test. |
| onStarted never fires on rejected start | 1 | 6 | C | idem. |
| onClosing awaited before durable close | 1 | 22 | R | Ordering: capture flush must finish before close. |
| onClosing skipped when no session | 1 | 6 | C | See no-session table. |
| start forwards settings, broadcasts session:changed, close broadcasts null, onClosed after close | 1 | 24 | R | Primary lifecycle test; keep, absorb the C rows. |
| start rejects malformed settings | 1 | 6 | R | |
| start rejects unknown localReasoningModelId | 1 | 10 | R | Validation (P2). |
| start accepts no localReasoningModelId | 1 | 8 | C | Row in one valid/invalid table. |
| start accepts catalog id | 1 | 9 | C | idem; hardcodes "qwen3.5-4b-instruct" (catalog coupling). |

## apps/desktop/src/main/ipc/ask.ipc.test.ts (1322)

All with fake providers/event logs/windows, real profile store. Heavy boilerplate (same 8-line deps block repeated ~25 times; a shared builder would cut ~200 lines).
| ask:ask returns askId, broadcasts tagged chunks | 1 | 52 | E | Fake provider + fake window; E2E Ask with fake Gemini would prove the same through the real renderer. Uncertain. |
| rejects malformed request before resolveProvider | 1 | 24 | R | Owner of the invalid-request table. |
| unexpected resolver error: logged, product sentence only to renderer | 1 | 36 | R | Security/UX: internal errors not leaked. |
| rejects assist-me with image | 1 | 20 | C | Row of invalid-request table. |
| rejects analyze-screen w/o image, explain w/o parent | 1 | 22 | C | idem. |
| rejects unknown action, blank question | 1 | 20 | C | idem. |
| accepts renderer's shape (imageRef undefined) | 1 | 38 | R | Real defect found live (panel hung on "Asking..."). |
| accepts null question | 1 | 32 | C | Valid-request row beside the previous. |
| still rejects empty/blank question | 1 | 24 | C | Duplicates part of "unknown action, blank question" and malformed. |
| relay: askAboutTheCall to panel only | 1 | 16 | R | Routing (panel only, not widget); uncertain: mock-heavy but real contract. |
| relay: analyze screen to panel only | 1 | 14 | C | Same shape. |
| relay: panel window resolved fresh | 1 | 16 | C | Implementation detail (toHaveBeenCalledTimes(2)). |
| relay: no panel -> no throw | 1 | 4 | C | |
| cutoff: flush request, reply, then barrier (ordering) | 1 | 60 | R | Observable ordering of the Ask protocol. |
| resolve-pending routes decision, rejects unknown | 1 | 48 | R | |
| ask:cancel aborts, one outcome row, never completed | 1 | 50 | R | |
| ask:cancel unknown id no-op | 1 | 5 | R | |
| session close aborts a preparing ask, one outcome row | 1 | 50 | R | |
| completed ask broadcasts thread:event-appended | 1 | 40 | R | Regression from live Gemini session (answer never shown). |
| non-completing ask broadcasts outcome event | 1 | 34 | R | |
| durable: phase request for missing profile | 1 | 16 | R | |
| durable: phase answer for mid-stream error | 1 | 26 | R | |
| durable: no outcome on success | 1 | 30 | C | Same setup as the completed-ask test; add `not.toHaveProperty("outcome")` there. |
| durable: no outcome for failed explain | 1 | 16 | R | |
| terminal: throwing window cannot end run (I1, I7) | 1 | 22 | R | Real robustness; uses a 10 ms sleep to prove absence (timing-based). |
| terminal: thread-append send throws, no second row | 1 | 17 | R | |
| terminal: save failure = one error terminal | 1 | 11 | R | |
| terminal: row goes to session current at Ask start | 1 | 36 | R | |
| terminal: abortAll waits for rows | 1 | 27 | R | |
| terminal: error after text -> interrupted row | 1 | 22 | R | |
| terminal: session close mid-answer -> interrupted row before abortAll resolves | 1 | 24 | R | |
| terminal: abortAll cap | 1 | 16 | R | |
| delta batching: coalesced, ordered, terminal last | 1 | 22 | R | `deltas.length < WORDS.length` depends on batching timing; uncertain flakiness. |
| delta routing: deltas only to panel | 1 | 18 | R | |

## apps/desktop/src/main/ai/recap-session.test.ts (665)

Real profile store; fake provider port and fake event log; the chunking/summary logic is real.
| first recap: 2 chunks, carries running summary, one recap event | 1 | 70 | R | Core algorithm + persisted event shape. |
| second recap: reuses predecessor, only newer speech | 1 | 50 | R | |
| "Nothing new to recap since HH:MM" | 1 | 38 | R | |
| fails: nothing said / provider refused / mid-chunk error; appends nothing | 1 | 56 | R | Three scenarios in one test (split would be clearer; uncertain). |
| cutoff respected, barrier run | 1 | 45 | R | |
| `proceed` treated as `wait` | 1 | 48 | R | Owner of this contract (recap.ipc duplicate should be dropped). |
| stalled chunk ends within deadline | 1 | 38 | R | Liveness. |
| abort between chunks stops loop | 1 | 40 | R | |
| refused provider persists nothing | 1 | 26 | C | Duplicate of the "refused" leg in the fail-trio test. |
| log: started/chunk_finished x2/finished, no conversation text | 1 | 75 | R | Privacy: logs never contain conversation text. Event-name asserts are change-detector-ish but small. |
| log: null (not 0) token fields when no usage | 1 | 28 | R | Uncertain; small distinct behaviour. |
| records the model that wrote the last chunk | 1 | 38 | R | ADR-0034. |

## apps/desktop/src/main/ai/reasoning-provider.test.ts (836)

Mocks the Gemini/Anthropic/local factories to prove they are NEVER built (appropriate for the confidential hard-stop). Real fs for availability.
| confidential refused; Gemini client/provider never built | 1 | 18 | R | Privacy hard stop. |
| non-confidential built with stored key | 1 | 20 | R | |
| no key -> port that errors, never throws | 1 | 25 | R | |
| managed local port used for confidential | 1 | 28 | R | |
| confidential routed to local base URL, Gemini untouched | 1 | 20 | C | Overlaps the managed-port test and the "gated by real availability" one. |
| profile override vs catalog first (both legs) | 1 | 36 | C | Covered by precedence rows; fold into one resolveLocalModelId it.each. |
| selected entry used as fallback, not catalog first | 1 | 28 | R | Regression C1; keep as owner of the model-id table. |
| non-catalog override falls back, never reports cloud id | 1 | 22 | R | |
| warns when override falls back | 1 | 22 | R | Uncertain: asserts log event name `provider.model_override` (change-detector) but also the substitution being visible. |
| no log when no override / valid override | 1 | 28 | C | Negative row of previous. |
| resolveSessionOrSettingsModelId: session wins | 1 | 4 | R | Pure precedence (ADR-0015). Could merge with next as it.each. |
| resolveSessionOrSettingsModelId: settings default when none | 1 | 4 | R | |
| profile override beats session choice | 1 | 22 | C | Same as "profile override" row. Hardcodes qwen ids. |
| no override uses session choice | 1 | 20 | C | Same as "selected entry" test. |
| non-catalog override falls back to session's choice | 1 | 22 | C | Same as the non-catalog test. |
| non-confidential routed local when global is local-llama | 1 | 15 | R | |
| 'server not running' reason, local port not built | 1 | 20 | R | |
| 'no model ready' ... | 1 | 20 | C | Title claims it is distinct from privacy refusal but asserts `/confidential/i` (i.e. the privacy refusal); redundant with the exact-wording test below. F-adjacent. |
| distinguishes noModel vs noServer, pinned user-facing string | 1 | 36 | R | Uncertain: pins copy verbatim ("bun run setup:local"); better to assert only noModel !== noServer. |
| computeLocalReasoningAvailable: no artifacts -> false | 1 | 3 | R | Truth table over real fs. |
| unverified entry -> false | 1 | 8 | R | |
| verified, weights missing -> false | 1 | 6 | R | |
| verified, binary missing -> false | 1 | 6 | R | |
| verified + weights + binary -> true | 1 | 8 | R | |
| confidential allowed when availability computed true; Gemini never touched even with key | 1 | 28 | R | Privacy. |
| confidential refused with exact policy wording when false | 1 | 22 | R | Pinned privacy string (policy contract). |
| openai: port on gpt-6.1-sol with key | 1 | 15 | R | Default model contract. |
| openai: no key -> error event | 1 | 25 | R | |
| anthropic: port on claude-sonnet-5-5 with key args | 1 | 28 | R | |
| anthropic: no key -> error event, factory not called | 1 | 28 | R | |
| anthropic: confidential refused, client never built | 1 | 20 | R | Privacy. |
| anthropic: confidential kept local | 1 | 20 | R | Privacy. |

## Proposed e2e scenarios

1. **E2E: Ask with fake Gemini, streamed answer saved to the thread.** Absorbs: ask.ipc "returns askId, broadcasts chunks" (E), thread.ipc "get-events" and "appendAndBroadcast" (E). Must assert: typing a question in the panel shows streamed text, one terminal state, the answer appears as a row in the thread and in the Answers tab, and survives reopening the session. Also cover cancel mid-stream (cancelled row, no completed answer) and provider error (product sentence only, no internal text). Harness: Gemini base-URL override env var pointing at a local fake SSE server; seeded userData with a profile; credentials injected (safeStorage stub or a test key file); reasoningMode=gemini.
2. **E2E: Panel and rail controls.** Absorbs: panel.ipc collapse / return-to-rail / visibility and moved broadcasts (4 E), checklist.ipc get/toggle/add/missing-session (5 E), rail-popover open and getState (2 E), session-window side/broadcast (2 E). Must assert: collapse and restore panel, switch tab, tick and add a checklist item, item persists after closing and reopening the app (userData seeded), open the display popover and pick a display, move the rail edge. Harness: seeded profile with a checklist, multi-window helper in the Playwright fixture, a way to read window bounds.
3. **E2E: Account sign-in (simulated).** Absorbs: account.ipc route and broadcast (2 E). Assert: signed-out -> start sign-in -> demo "authorize" -> signed-in UI in every window -> sign out; "open web" target does not open arbitrary URLs. Harness: simulated account service flag on, `shell.openExternal` spy.
4. **E2E: Profiles CRUD.** Absorbs: profiles.ipc full round trip (1 E). Assert: create, rename (revision), add note with spaces in the name, edit checklist, delete with confirmation, and that edits are blocked with a clear message while a session is active. Harness: seeded userData.
5. **E2E: Start a session, close it, see it in History, and Recap.** Absorbs: session.ipc list-history (E), recap.ipc generate happy path (E); corroborates the session.ipc lifecycle and meetings.ipc thread rows (which stay R). Assert: Home start -> widget shows -> close -> history lists it with digest status -> generate recap and see progress then done with text. Harness: fake Gemini server (shared with 1), fixture audio or a transcription stub so there is speech in the log, seeded profile.
6. (Low value, uncertain) **E2E: download a local model shows progress and cancel.** Absorbs: llm-models.ipc progress broadcast (1 E). Harness: fake Hugging Face server and catalog URL override; probably not worth it, keep the unit cancel/abort tests.

## Suspected defects, vacuous tests and fragility

- **settings-store.test.ts "a retired transcription mode / reads a stored local-whisper..."**: writes `"local-parakeet"` to the file, never `"local-whisper"`. It passes with `migrateTranscriptionMode` deleted. Vacuous. Fix: write `local-whisper`, expect `local-parakeet`.
- **recap.ipc.test.ts "recap:resolve-pending forwards a decision..."**: the fake `awaitDecision` returns proceed then cancel on its own; the `invoke("recap:resolve-pending")` call is not connected to it. The test's name claims forwarding that it does not prove (its own comment says forwarding is "covered elsewhere"). 100 lines for what recap-session.test.ts "`proceed` treated as `wait`" already proves. Fix: keep one small assertion that the channel validates and forwards through the real decisions map.
- **verify-anthropic-key.test.ts "fails when the model ends its turn with no text"**: asserts only `ok === false`; the OpenAI and Gemini equivalents assert the message. Same for verify-gemini "does not count thinking text as an answer". Weak, not vacuous.
- **verify-anthropic-key.test.ts "ceiling is 1024"**: D, copied constant.
- **reasoning-provider.test.ts "'no model ready' ... distinct"**: title says it is distinct from the privacy refusal but asserts `/confidential/i`, i.e. the privacy refusal. Title lies; merge into the exact-wording test.
- **thread.ipc.test.ts capture-failed**: asserts the literal log `fn` string `"thread.ipc:capture.failed"` (change-detector).
- **settings-store "shortcuts: falls back to that action's default when corrupted"**: expectation is `{...DEFAULT_SHORTCUTS, togglePanel: DEFAULT.togglePanel}`, i.e. the defaults, so it cannot show that an unrelated valid rebinding was kept.
- **Catalog coupling (will break on catalog edits, not on bugs)**: llm-models.ipc and settings-store "accepts an unverified entry" require at least one `verified:false` entry (today only `llama-3.1-8b-instruct`; llm-models throws at module load if there is none). session.ipc and reasoning-provider hardcode `qwen3.5-4b/9b/2b-instruct`. Outdated comments claim "every real entry is verified:false".
- **Timing-based assertions (flake risk under load)**: ask.ipc terminal-discipline tests use `setTimeout(10)` to prove nothing else happens; session.ipc generate-digest waits two microtask ticks; ask.ipc delta-coalescing asserts `deltas.length < 40`, which depends on the batching timer; verify-gemini and ask-cutoff use fake timers (fine).
- **Boilerplate**: ask.ipc.test.ts repeats the same 8-line `askSessionDeps` block about 25 times (a shared builder would drop ~200 lines); every `.ipc.test.ts` re-declares the same `handlerFor/invoke` helper (~12 lines x 14 files, a shared helper in `src/main/test/`).
- No test here looks like it guards a live defect that is currently failing. Several are regression tests for real past defects (session-display multi-monitor 2026-10-19, context-preparation dead run, settings allow-list, log err.stack, ask imageRef undefined, thread:event-appended).

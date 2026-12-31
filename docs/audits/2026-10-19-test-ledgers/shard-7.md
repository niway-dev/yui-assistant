# Ledger shard 7 (overlay-core domain tests, tokens, web-ui Button)

Method: every file read in full; production code skimmed or grepped for usage. Nothing was run, so "suspected fails" are by reading only. "it.each" counts as one declaration. Marks: R retain, F fix, C consolidate, E e2e, D delete.
No row was marked E: this shard is almost entirely pure logic (parsers, state machines, storage formats, security gates). The e2e scenarios in section 3 are additive, not replacements.

## 1. Per-file ledgers

### packages/overlay-core/src/post-session-loop.integration.test.ts (178 lines)

| test                                                                                     | decls | mark | evidence                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| session 1 closes -> scripted digest -> history.md -> session 2 stable prefix contains it | 1     | R    | Phase 9 exit criterion; real fs, real modules, only the model faked. Trips if digest write or `assembleStablePrefix` drops history. Desktop wiring (session-manager -> ask-session) is not covered; see scenario S2. |
| third session accumulates both digests in order                                          | 1     | R    | Observable ordering contract (indexOf order). Cheap.                                                                                                                                                                 |

### profile-migration.test.ts (60)

| test                                                              | decls | mark | evidence                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| replaces unmodified legacy seed, leaves edited/new, idempotent    | 1     | R    | Migration contract; four fixtures cover exact, trailing-whitespace, edited, fresh; second run migrates nothing.                                                                                                                                                   |
| preserves name, confidential, model and unknown frontmatter lines | 1     | F    | Title claims unknown frontmatter lines but `createProfile` cannot write any, and the assertion checks only name/confidential/model. Fix: write profile.md by hand with `custom-tag: keep-me`, migrate, assert the line survives and instructions became the seed. |

### profile-notes-tool.test.ts (90)

| test                                                | decls | mark | evidence                                                                                                                          |
| --------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------- |
| finds matching lines across notes, case-insensitive | 1     | R    | Exact result shape for the one read-only model tool.                                                                              |
| caps snippet at three lines                         | 1     | R    | Limit contract.                                                                                                                   |
| blank query returns no matches                      | 1     | R    | Title says "touches no note" but only matches=[] is asserted (weak, uncertain). Could assert no match for a query that would hit. |
| no matches when nothing matches                     | 1     | C    | Merge with "profile with no notes" into one `it.each` of empty-result cases.                                                      |
| profile with no notes at all                        | 1     | C    | See above.                                                                                                                        |

### profile.test.ts (464)

| describe                                                                                                                           | decls | mark | evidence                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| deriveProfileSlug (it.each)                                                                                                        | 1     | R    | Slug rules are on-disk folder names.                                                                                                                                                              |
| isValidProfileSlug rejects each / note filename rejects unsafe / rejects escape / accepts listNotes-visible                        | 4     | R    | Path-traversal security and filename round-trip.                                                                                                                                                  |
| "accepts a well-formed slug" and "accepts a well-formed note filename"                                                             | 2     | C    | Fold into the it.each tables as positive rows.                                                                                                                                                    |
| notes with hand-chosen names: read, rewrite, delete by listed filename                                                             | 1     | R    | Real regression shape (listed-but-unusable notes).                                                                                                                                                |
| createProfile: folder shape + seed default; explicit overrides; empty name; no usable slug; collision                              | 5     | R    | Storage layout and rejection contracts.                                                                                                                                                           |
| createProfile: "never leaves partial dir on failure"                                                                               | 1     | C    | It triggers the collision pre-check, not a mid-write failure; the real crash case is the next test. Merge into the collision test.                                                                |
| createProfile: leftover .tmp-create-\* invisible to listProfiles                                                                   | 1     | R    | Crash-recovery contract.                                                                                                                                                                          |
| read/writeProfileDocument: round-trip; unknown frontmatter preserved; stale revision rejected; rename keeps slug; null for missing | 5     | R    | File format and optimistic concurrency.                                                                                                                                                           |
| hand-edit / app-edit convergence                                                                                                   | 1     | R    | Hand-written profile parsed identically (format contract). Overlaps the round-trip test partly.                                                                                                   |
| checklist: empty read; null revision when missing; round-trips                                                                     | 3     | R    | See next row for the exception.                                                                                                                                                                   |
| checklist "round-trips items with stable ids"                                                                                      | 1     | F    | Only item texts are asserted, ids are ignored. Fix: assert ids survive a read-write-read. (Counted in the 3 above? No: 3 = empty, missing, round-trip; the round-trip is the F row, so R=2, F=1.) |
| notes: write/read/list/delete; refuses delete unconfirmed; traversal rejected                                                      | 3     | R    | Destructive-action and security.                                                                                                                                                                  |
| notes: lists none for fresh profile                                                                                                | 1     | C    | Fold into write/read/list test as the initial state.                                                                                                                                              |
| history.md: empty with revision; write and read back                                                                               | 2     | R    | Storage format.                                                                                                                                                                                   |
| listProfiles/profileExists (3)                                                                                                     | 3     | R    | Missing root, ordering, invalid slug.                                                                                                                                                             |
| deleteProfile (3)                                                                                                                  | 3     | R    | Confirmation gate, full delete, missing slug.                                                                                                                                                     |

Tally: R 31, F 1, C 4 (36 decls).

### provider-port.test.ts (153)

| test                                                | decls | mark | evidence                                                                          |
| --------------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------- |
| type guards narrow exactly their own kind           | 1     | D    | Restates `e.type === x`; tautological, no credible failure that other tests miss. |
| collect accumulates deltas/tool calls/results       | 1     | R    | Stream protocol.                                                                  |
| throws error message on error event                 | 1     | R    |                                                                                   |
| usage carried, omitted not zero-filled              | 1     | R    | Protocol detail.                                                                  |
| throws without terminal event                       | 1     | R    |                                                                                   |
| signal: cancellation distinct from missing terminal | 1     | R    | Cancel semantics (D10).                                                           |
| signal: missing terminal when not aborted           | 1     | C    | Merge into the "without terminal" test as a second row.                           |

### reasoning-selection.test.ts (181)

| describe                                                                                                | decls | mark | evidence                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| defaults: transcription local-parakeet; reasoning local-llama (with rationale)                          | 2     | R    | Default contract; fresh install must be reachable.                                                                      |
| resolveTranscriptionMode passes the global value                                                        | 1     | D    | Returns its input; tautological.                                                                                        |
| retired mode: not valid; migrates with migratedFrom; live mode untouched; unrecognised is not "retired" | 4     | R    | Settings migration. E scenario S6 adds the real-launch check.                                                           |
| resolveReasoningMode non-confidential uses global                                                       | 1     | C    | Merge into the confidential test as a table.                                                                            |
| confidential forces local-llama                                                                         | 1     | R    | Security/privacy.                                                                                                       |
| resolveGeminiModelId: fallback; override trimmed; ignores non-gemini                                    | 3     | R    |                                                                                                                         |
| gemini default + fallback chain (hard-coded ids)                                                        | 1     | C    | Three provider "default + chain" tests (gemini/openai/anthropic) should be one it.each so a model bump touches one row. |
| openai default + chain                                                                                  | 1     | C    | See above.                                                                                                              |
| anthropic default + chain                                                                               | 1     | C    | See above.                                                                                                              |
| anthropic chain no duplicate; claude-\* override only                                                   | 2     | R    |                                                                                                                         |
| type guards closed set                                                                                  | 1     | R    | Validates stored settings values.                                                                                       |

Tally: R 13, C 4, D 1.

### reasoning-session.test.ts (368)

| test                                                  | decls | mark | evidence                                                                                                                        |
| ----------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| confidential with no local: refused, no adapter built | 1     | R    | Core privacy guarantee (spies prove builders never called). S1 adds the real-app check.                                         |
| every confidential refused for each global mode       | 1     | C    | Same as above with 4 modes; make it an it.each of the first test.                                                               |
| non-confidential builds gemini once with resolved id  | 1     | C    | Routing table (mode -> builder, model id) is repeated 4 times (gemini, default id, local, openai, anthropic). Make one it.each. |
| falls back to shipped default model id                | 1     | C    | Same table.                                                                                                                     |
| routes local-llama to local builder                   | 1     | C    | Same table.                                                                                                                     |
| local reason passed through verbatim                  | 1     | R    | Contract that the module does not rephrase.                                                                                     |
| privacy vs environment refusal distinguishable        | 1     | C    | Duplicates test 1 and the verbatim test.                                                                                        |
| confidential + local available builds local port      | 1     | R    | Usable confidential path.                                                                                                       |
| openai routes with default model                      | 1     | C    | Routing table.                                                                                                                  |
| openai ignores non-gpt override                       | 1     | R    | Only coverage of openai override handling.                                                                                      |
| anthropic routes with sonnet 5.5                      | 1     | C    | Routing table.                                                                                                                  |
| anthropic ignores non-claude override                 | 1     | C    | Duplicates `resolveAnthropicModelId` test in reasoning-selection.                                                               |
| anthropic never built for confidential                | 1     | R    | Privacy; local available variant not covered elsewhere.                                                                         |

Tally: R 5, C 8. Style note: `vi.fn` spies that assert call counts are change-detectors for routing, which is why they are table candidates; the privacy ones stay.

### recap.test.ts (117)

| test                                              | decls | mark | evidence                                                                                                 |
| ------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------- |
| instruction fixes four sections                   | 1     | D    | `toContain` on a prompt constant; copied constant. recapLead parse test covers the part code depends on. |
| chunks turns under budget, never splitting a turn | 1     | R    |                                                                                                          |
| empty turns                                       | 1     | C    | Add as row to the chunk test.                                                                            |
| exact-budget boundary                             | 1     | R    | Off-by-one guard.                                                                                        |
| renderChunk + recapUserContent                    | 1     | R    | Prompt wire format.                                                                                      |
| latestRecap + recapLead                           | 1     | R    |                                                                                                          |
| latestRecapAt cutoff                              | 1     | R    | Inclusive-boundary contract.                                                                             |

### screenshot-ref.test.ts (55)

| test                                                             | decls | mark | evidence                                     |
| ---------------------------------------------------------------- | ----- | ---- | -------------------------------------------- |
| filename embeds timestamp+token                                  | 1     | R    | Persisted filename format.                   |
| deterministic for same inputs                                    | 1     | D    | Pure function tautology.                     |
| differs for different token                                      | 1     | D    | Template contains the token; same as test 1. |
| prefix with screenshots dir                                      | 1     | R    | Persisted ref format.                        |
| never contains backslash                                         | 1     | C    | Add to the prefix test.                      |
| isPlausibleRelativeImageRef accepts                              | 1     | R    |                                              |
| isPlausibleRelativeImageRef rejects (abs, drive, data URI, long) | 1     | R    | Security-ish validation of stored refs.      |

### session-context.test.ts (85)

| test                                                 | decls | mark | evidence                                                                                                                                                                                                                                                           |
| ---------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| type guards (speech, screen, ask, checklist)         | 4     | D    | Tautological discriminant checks on literals; guards are exercised by digest/transcript-md/bounded-transcript tests.                                                                                                                                               |
| AskEvent question:null accepted                      | 1     | D    | Asserts a literal equals itself; type-level.                                                                                                                                                                                                                       |
| SpeechEvent.echo absent / settable                   | 2     | D    | Asserts a fixture's own fields (`speech.echo` undefined, spread copy).                                                                                                                                                                                             |
| createSessionContext shape                           | 1     | D    | Test-only seam: `createSessionContext`/`appendSessionEvent` (the pure ones in session-context.ts) have no production caller; grep shows only this test. The production `appendSessionEvent` is session-store's. Consider deleting the dead helpers with the tests. |
| appendSessionEvent returns new / no mutation / order | 3     | D    | Same dead helper.                                                                                                                                                                                                                                                  |

Retention verdict: no public/protocol/storage contract; event types remain as types.

### session-store.test.ts (266)

| describe                                                                                   | decls | mark | evidence                                                                              |
| ------------------------------------------------------------------------------------------ | ----- | ---- | ------------------------------------------------------------------------------------- |
| generateSessionId: filesystem-safe and sorts; no same-ms collision                         | 2     | R    | On-disk folder names.                                                                 |
| createSession initial metadata; readSessionMetadata null for unknown                       | 2     | R    | Storage format.                                                                       |
| injected sessionId honoured                                                                | 1     | D    | Test-only seam (option exists for deterministic tests); asserts the option is echoed. |
| append events JSONL isolated per session; unknown reads empty                              | 2     | R    | Exact raw file bytes.                                                                 |
| closeSession stamps, pending digest, transcript; refuses re-close without resetting digest | 2     | R    | State machine and data-loss guard.                                                    |
| regenerateTranscript/readTranscript; null when none                                        | 2     | R    |                                                                                       |
| updateSessionMetadata mutator throws; unknown id                                           | 2     | R    |                                                                                       |
| resetSessionDigestForRetry                                                                 | 1     | R    | Only failed->pending tested although title says failed/refused (uncertain gap).       |
| listSessions: missing root; order; skips bad dir                                           | 3     | R    |                                                                                       |
| deleteSession unconfirmed / confirmed                                                      | 2     | R    | Destructive gate.                                                                     |
| session settings stored/absent                                                             | 1     | R    | Storage format.                                                                       |

### speech-from-transcription.test.ts (209)

| test                                     | decls | mark | evidence                                                                                                                                                     |
| ---------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| mic=me, system=them, t onset, durationMs | 1     | R    | Event shape.                                                                                                                                                 |
| drops hallucinated segments, joins rest  | 1     | R    |                                                                                                                                                              |
| null when nothing survives               | 1     | R    |                                                                                                                                                              |
| echo flag only mic within window         | 1     | R    |                                                                                                                                                              |
| onDropped reports reason and score       | 1     | C    | Four diagnostic-callback tests; merge into one "calibration hooks" test (dropped, scored, echo-scored). They protect ADR-0023 calibration data, so keep one. |
| says nothing when every segment kept     | 1     | C    | See above.                                                                                                                                                   |
| onScored reports every segment           | 1     | C    | See above.                                                                                                                                                   |
| onEchoScored mic only                    | 1     | C    | See above.                                                                                                                                                   |
| keeps working with no reporter           | 1     | D    | Asserts the same null result as the earlier "nothing survives" test.                                                                                         |

### testing/audio-fixtures.test.ts (120)

These test a test helper (`generateBurstFixture`, `encodeWav/decodeWav` in `./testing`), used by benches and other tests.

| test                                                                              | decls | mark | evidence                                                                              |
| --------------------------------------------------------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------- |
| encode/decode round-trip, preserves rate, clamps, rejects non-WAV, canonical size | 5     | C    | Production `encodeWav16` has its own wav.test; move these rows next to it, one table. |
| exact silence outside burst                                                       | 1     | R    | Ground truth other VAD tests rely on.                                                 |
| burst RMS = amplitude/sqrt2                                                       | 1     | R    | Same; a wrong fixture would silently corrupt VAD tests.                               |
| noise bounded                                                                     | 1     | D    | Fixture implementation detail.                                                        |
| deterministic same seed                                                           | 1     | D    | Pure tautology.                                                                       |
| different seed differs                                                            | 1     | D    |                                                                                       |
| bursts list carried unchanged (`toBe`)                                            | 1     | D    | Identity check of an input.                                                           |
| wav decodes to same audio (rate + length only)                                    | 1     | D    | Weak and duplicate of round-trip.                                                     |

### testing/text-fixtures.test.ts (28)

| describe                                       | decls | mark | evidence                                                                                      |
| ---------------------------------------------- | ----- | ---- | --------------------------------------------------------------------------------------------- |
| ECHO_FIXTURES non-empty+unique; has both cases | 2     | D    | Tests the test data.                                                                          |
| HALLUCINATION_FIXTURES same                    | 2     | D    | Same. The consuming tests (transcript-filter shared fixtures) fail loudly if the data is bad. |

### thread-view.test.ts (555)

| describe                                                                                                                                 | decls | mark | evidence                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------- |
| empty input                                                                                                                              | 1     | C    | Fold into mixed sequence.                                         |
| speech merging (window, boundary inclusive, past window, speakers, echo change, three, past screen, past checklist, sort, custom window) | 10    | R    | This is the visible Thread row model; precise boundary math.      |
| screen rows: caption preserved; absent                                                                                                   | 2     | C    | One test.                                                         |
| ask: attaches only explicit imageRef                                                                                                     | 1     | R    | Ownership rule.                                                   |
| ask: passes mode / askId,action,sources,evidenceRef / outcome / finishReason / interrupted                                               | 5     | C    | Optional-field pass-through; one table-driven test.               |
| ask: never claims preceding screenshot; none preceded; never after the question                                                          | 3     | C    | Same rule, three framings; one test.                              |
| ask: null question passes through                                                                                                        | 1     | R    |                                                                   |
| checklist pass-through                                                                                                                   | 1     | C    | Covered by mixed sequence.                                        |
| speech duration: close gap with durationMs; backward compat                                                                              | 2     | R    |                                                                   |
| span budget (soft, cross soft, hard cap, closing quote, no change, prefix-stable, late re-sort, custom)                                  | 8     | R    | Turn-boundary algorithm; prefix-stable test is a strong property. |
| endsSentence (it.each x2)                                                                                                                | 2     | R    |                                                                   |
| mixed realistic sequence                                                                                                                 | 1     | R    |                                                                   |
| explanation fold, orphan drop                                                                                                            | 1     | R    |                                                                   |
| recap projection                                                                                                                         | 1     | R    |                                                                   |
| gap row                                                                                                                                  | 1     | R    |                                                                   |

Tally: R 28, C 12.

### transcript-filter.test.ts (178)

| describe                                                                            | decls | mark | evidence                                                 |
| ----------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------- |
| isBracketedNonSpeechTag: documented examples (each)                                 | 1     | R    |                                                          |
| multi-word bracket / paren / asterisk                                               | 3     | C    | Add as rows in the documented table.                     |
| whitespace; parenthetical aside; leading-bracket; ordinary; mismatched types        | 5     | R    | Negative cases that prevent eating real speech.          |
| isKnownJunkPhrase: documented, case, punctuation, substring false, custom list      | 5     | R    |                                                          |
| isKnownJunkPhrase ordinary speech false                                             | 1     | C    | Duplicate of filterHallucination "keeps ordinary".       |
| filterHallucination: documented bracketed (each), junk phrase, keeps ordinary       | 3     | R    | Reason attribution.                                      |
| filterHallucination custom config                                                   | 1     | C    | Duplicate of isKnownJunkPhrase custom list.              |
| confidence branch: drops (each), keeps (each), absent, attribution, exact threshold | 5     | R    | Measured values; boundary.                               |
| default threshold in measured gap                                                   | 1     | R    | Default contract with rationale.                         |
| no noSpeechProb threshold                                                           | 1     | D    | Asserts absence of a removed property (change detector). |
| shared fixtures (each)                                                              | 1     | R    | Table of keep/drop cases.                                |

### transcript-md.test.ts (210)

| test                                                     | decls | mark | evidence                                                    |
| -------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------- |
| pure/same output twice                                   | 1     | D    | Tautology.                                                  |
| header: id, profile, timestamps; in progress; empty note | 3     | R    | Exported artifact format.                                   |
| all kinds sorted                                         | 1     | R    | Ordering. Note `indexOf("c1")` is loose but currently safe. |
| null question "About the call"                           | 1     | R    |                                                             |
| echo flagged not dropped                                 | 1     | R    |                                                             |
| refused ask rendered as note                             | 1     | R    |                                                             |
| interrupted ask labelled                                 | 1     | R    |                                                             |
| Me/Them labels                                           | 1     | R    |                                                             |
| explanation placed after parent; orphan kept             | 2     | R    | Strong ordering test.                                       |
| recap heading                                            | 1     | R    |                                                             |
| gap line                                                 | 1     | R    |                                                             |

E overlap: S5 covers the same file from the user side.

### transcription-health.test.ts (266)

| describe                                                                                                         | decls | mark | evidence                                                    |
| ---------------------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------- |
| one row per state (17 rows)                                                                                      | 17    | R    | Pure state machine behind the status chip; spec §4.1 table. |
| cross-row rules (degraded decay, down beats, stale report, paused beats degraded, since stability, lastSpeechAt) | 6     | R    |                                                             |

### vad.test.ts (492)

| describe                                                                                                       | decls | mark | evidence                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| thresholds not equal to prior implementation's values (0.02/0.01)                                              | 1     | D    | Negative constants; provenance, not behaviour. Uncertain: if the owner treats ADR-0002 clean-room as a compliance check, keep.                                                                           |
| silence frames not 15/30                                                                                       | 1     | D    | Same.                                                                                                                                                                                                    |
| offset below onset (hysteresis)                                                                                | 1     | R    | Invariant the state machine relies on.                                                                                                                                                                   |
| maxSegmentSeconds is 12                                                                                        | 1     | R    | Default contract (uncertain: constant copy).                                                                                                                                                             |
| idle, spike, onset+pre-roll, pre-roll cap                                                                      | 4     | R    |                                                                                                                                                                                                          |
| brief dip; ends on silence with trimming                                                                       | 2     | R    |                                                                                                                                                                                                          |
| D22 cut, zero-frame regression, voice-only cap                                                                 | 3     | R    | Regression-guarding.                                                                                                                                                                                     |
| channel labels segments                                                                                        | 1     | R    |                                                                                                                                                                                                          |
| channel independence                                                                                           | 1     | F    | Assertions pass even if state were shared (sys is just fed a spike then a silence frame, both null). Fix: after mic reaches speech, assert `sys.isSpeaking()` false and mic still true after sys frames. |
| reset clears ring                                                                                              | 1     | R    |                                                                                                                                                                                                          |
| isSpeaking through open/close/cut/flush                                                                        | 1     | R    |                                                                                                                                                                                                          |
| chunkIntoFrames (2)                                                                                            | 2     | R    |                                                                                                                                                                                                          |
| flush: up to cutoff; no shared frame regression; cutoff = last frame; idle null; cutoff before segment; labels | 6     | R    | Reproduced bug P4.                                                                                                                                                                                       |
| flush consumed then silence; flush consumed -> not speaking                                                    | 2     | C    | The second duplicates the isSpeaking test's flush branch; merge. Count: 1 C, 1 R.                                                                                                                        |

Tally: R 23, F 1, C 1, D 2.

### wav.test.ts (35)

| encodeWav16 canonical header; round-trip via decoder | 2 | R | Byte-exact WAV header sent to the STT engine. |

### wer.test.ts (25)

| 4 tests | 4 | R | Metric math, tooling only (bench-stt). Cheap, precise. |

### packages/tokens/src/drift.test.ts (19)

| committed CSS equals generateCss | 1 | R | Guards a committed generated artifact. A CI `generate && git diff --exit-code` would do the same; keeping is fine. |

### packages/tokens/src/generate.test.ts (39)

| :root contains all tokens; .dark contains dark tokens | 2 | C | Both iterate the same tables the generator reads (mock implements assertion); drift test already pins the full output. Merge into one test or a snapshot. |
| every property prefixed --mt- | 1 | R | Real contract (no shadcn collision). |
| empty prefix | 1 | R | Config contract. |

### packages/tokens/src/tokens.test.ts (19)

| light/dark define exactly THEME_TOKEN_NAMES | 1 | D | `TokenSet` is typed; TypeScript already enforces key parity at check-types. |
| no token empty string | 1 | R | Cheap runtime invariant types do not cover (uncertain value). |

### packages/web-ui/src/components/**tests**/button.test.tsx (16)

| renders children as button | 1 | D | "Renders without crashing" on a shadcn primitive. |
| reflects disabled | 1 | D | Asserts the native `disabled` attribute is passed through. Template leftover. |

## 2. Summary

| mark  | decls | approx test lines                           |
| ----- | ----- | ------------------------------------------- |
| R     | 212   | ~3,300                                      |
| F     | 3     | ~45                                         |
| C     | 50    | ~560                                        |
| E     | 0     | 0                                           |
| D     | 34    | ~260                                        |
| total | 299   | 4,228 file lines incl. imports and fixtures |

Line figures are rough (per-test spans incl. fixture setup). Net effect if actioned: delete about 34 decls, fold about 50 into about 15, leaving about 230 decls; the real savings are small because this shard is pure domain logic and mostly worth keeping.

## 3. Proposed e2e scenarios (additive; they do not replace unit rows)

S1. Confidential profile never reaches a cloud provider. Absorbs the product-level view of reasoning-session rows 1, 2, 8 and anthropic-confidential (keep those at unit; they are the cheap guard). Assert: with a confidential profile and global mode gemini/openai/anthropic, an Ask either runs local or shows the refusal, and zero requests leave for provider hosts. Needs: network interception in Playwright (route/abort + request log), fake local model or "local unavailable" switch, profile fixture.

S2. Second session knows the first (post-session-loop, plus session-store close). Close session 1 with seeded speech, run digest through a stubbed provider, start session 2, ask a question, assert the outgoing request prefix contains the digest. Needs: provider stub that records the payload, ability to seed events.jsonl, a fixed clock.

S3. Profile folder is the source of truth. Create a profile in the UI, hand-edit profile.md on disk, see the edit in the app, make a stale save and see the conflict, delete with confirmation. Absorbs profile.test hand-edit/stale-revision/delete UI-visible rows only as extra coverage. Needs: temp profiles root, fs access from the test.

S4. Live capture health and thread. Feed a fixture WAV through the capture seam: speech appears as merged turns, an echoed mic turn is flagged, killing the engine shows Recovering then Listening. Absorbs the end-to-end view of speech-from-transcription, thread-view mixed sequence and transcription-health. Needs: audio injection and a controllable fake engine.

S5. End session and export transcript. Run a session with a refused ask, an interrupted ask, a gap and an explanation, export, assert the markdown. Absorbs the user-visible side of transcript-md. Needs: deterministic ask outcomes and an export path the test can read.

S6. Settings migration on launch. Seed settings.json with `local-whisper`, launch the built app, assert mode shows local-parakeet and old sessions still open. Absorbs the launch-level check of reasoning-selection retired-mode rows. Needs: seeded userData dir.

## 4. Defects and suspicions

- vad "keeps two channels' state fully independent" is vacuous (passes with shared state).
- profile-migration "preserves ... unknown frontmatter lines" never exercises unknown lines.
- profile "round-trips items with stable ids" ignores ids.
- session-context.ts `createSessionContext` and its `appendSessionEvent` appear to be dead code (only the test references them); the test is the only thing keeping them alive.
- No test looked like it currently fails (nothing was executed). Staleness risk: hard-coded model ids (gemini-3.8-flash, gpt-6.1-sol, claude-sonnet-5-5) are repeated in reasoning-selection and reasoning-session, so each model bump edits many tests; that is the main reason for the C marks there.
- resetSessionDigestForRetry is tested only from `failed`, although the title and docs mention `refused` too (uncertain gap).

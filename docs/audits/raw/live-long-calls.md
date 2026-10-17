# Audit: the live session during long calls (1-3 h)

Branch `feat/home-v2-design`, read-only code audit. Nothing was run. Line numbers are from the working tree at audit time.
Paths are relative to `apps/desktop/src/` unless they start with `packages/`.

## 1. How it works today

1. Speech: renderer VAD cuts segments of at most 12 s (`packages/overlay-core/src/vad.ts:108`), sends PCM over IPC (`renderer/src/features/capture/capture-engine.ts:511`). Main queues at most 20 (`main/transcription/transcription-service.ts:249`, overflow at `:821-831` becomes a `gap` event), decodes one at a time.
2. Each decoded segment becomes one `speech` event: appended to `<session>/events.jsonl` (append-only, `packages/overlay-core/src/event-log.ts:132-139`) and broadcast alone, not as a full transcript, to every window (`main/ipc/thread.ipc.ts:56-71`).
3. The panel keeps all events in React state (`renderer/src/features/thread/use-thread-events.ts:39`), re-projects the whole array on each event (`thread-view.tsx:118`, `packages/overlay-core/src/thread-view.ts:166`) and renders every row, not virtualised (`thread-view.tsx:203`).
4. Ask: `runAsk` re-reads the whole `events.jsonl` (`main/ai/ask-session.ts:294-296` -> `main/session/session-manager.ts:649-652`) and builds the transcript with `buildBoundedTranscript` (`ask-session.ts:328-337`).
5. Transcript caps (`packages/overlay-core/src/bounded-transcript.ts:49-52`): window 15 min measured back from the last turn (`:144-148`), `maxTurns` 40 (`:149`), `maxChars` 16,000 (`:150-152`), `focusTurns` 3. A lone turn over the cap is cut from the front (`:160-173`). Echo turns are excluded (`:89`).
6. If a manual Recap exists with `coverageEnd <= cutoff`, the request sends `## Earlier conversation` (recap text) plus turns after the coverage (`bounded-transcript.ts:142,177-181`). Recap is manual only; nothing schedules it (`main/index.ts:592`, `main/ipc/recap.ipc.ts`).
7. Prompt = stable prefix (core instructions + profile instructions + ALL `context/*.md` notes + full `history.md` + checklist; no cap, `ask-session.ts:282-312`, `packages/overlay-core/src/profile.ts:243-262`) then volatile suffix (transcript, screenshot ref, question) (`packages/overlay-core/src/payload.ts:72-101`).
8. Request = one system prompt + ONE user message (`ask-session.ts:372-379`). No earlier answers, no chat history. Effort `low`. No output-token cap anywhere in `main/ai/`.
9. Screenshot: PNG from `desktopCapturer` (`main/capture/screenshot-capture.ts:43-60`) saved to `<session>/screenshots/` (`main/thread/screenshot-store.ts:48-62`), never deleted. On an Ask it is re-read from disk and base64-encoded each time (`screenshot-store.ts:94-95`, `ask-session.ts:356-370`). Only the relative `imageRef` goes in events.
10. Deadlines: first chunk 20 s cloud / 90 s local, overall 120 s (`main/ai/ask-deadlines.ts:10-13`); per-model budget 6 s at `low` effort (`main/ai/chat-provider.ts:75-81`); barrier wait 3 s (`ask-session.ts:84`).
11. Persisted: `events.jsonl` per event; `ask` row + `evidence/<askId>.json` (full system prompt + user text, `main/ai/evidence-store.ts:43-56`, `ask-session.ts:548-582`) per completed Ask; `session.json` only at start/close/digest; log file batched every 2 s, 5 MB rotation, 7-day prune (`main/observability/file-sink.ts:12-16`).
12. Local llama: one `llama-server` child is started and stopped per request (`main/reasoning/local-reasoning.ts:52,77`), fixed `-c 8192` (`:60`), requests serialised on one slot (`:21,44`).
13. End of call: digest sends the ENTIRE transcript in one request (`packages/overlay-core/src/digest.ts:235-247`), 60 s first chunk / 120 s overall (`:69-70`), 3 attempts (`:80`); the result is appended to `history.md` (20 entries kept, `:82`), which feeds every later Ask.

## 2. Worked cost estimate (2-hour call)

Assumptions (mine, labelled): 150 words/min; 5.5 chars/word; 1.33 tokens/word (English). Spanish is about 1.2-1.4x more tokens per char (assumption, not measured). Output 400 tokens/Ask and 0 thinking tokens (not in repo; `reasoningTokens` is logged at `ask-session.ts:479`, so this can be measured). No screenshot, no tool loop, no cache hit, empty notes.
Prices come only from the repo: OpenAI Sol and Anthropic Sonnet 5.5 are $2 in / $10 out per M tokens; Luna and Haiku 5.5 are $0.10 / $0.50 (`docs/adr/0030-openai-as-a-direct-reasoning-provider.md:30`, `docs/adr/0031-anthropic-as-a-third-reasoning-provider.md:36`, `packages/overlay-core/src/reasoning-selection.ts:209,240`). GPT-6.1 Sol cache read is $0.10/M (`docs/specs/2026-10-13-thinking-models-and-timing.md:442`).

| Quantity                                                | Value                                                                                                            | Source / formula                                                                                                                              |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Whole transcript at 2 h                                 | 18,000 words, about 100k chars, about 24k tokens                                                                 | 150 x 120 x 1.33                                                                                                                              |
| Transcript sent per Ask, steady state (after minute 15) | 3.0k tokens typical (15 min), 4.0k tokens at the 16,000-char cap                                                 | `bounded-transcript.ts:49-52`; flat, does NOT grow with the call                                                                              |
| Stable prefix, empty notes                              | about 0.9k tokens (803 core + 90 profile, measured in a past build)                                              | `docs/progress.md:6491-6493`                                                                                                                  |
| Stable prefix with 20 digests in `history.md`           | about +3k to +6k tokens (20 x 10-15 lines, my estimate)                                                          | `digest.ts:82,84-93`; `ask-session.ts:288-310`                                                                                                |
| Input per Ask (table basis)                             | about 5.0k tokens (0.9k + 4.0k + 0.1k)                                                                           |                                                                                                                                               |
| Screenshot, if attached                                 | about +1.0k tokens on Gemini (measured once, old model); other providers: not in repo                            | `docs/progress.md:6495`                                                                                                                       |
| Gemini 3.8 Flash price                                  | not in repo                                                                                                      | per-Ask cost = in_tok x p_in + out_tok x p_out                                                                                                |
| Cost per Ask, Sol or Sonnet 5.5                         | $0.0100 in + $0.0040 out = **$0.0140**                                                                           | 5.0k x 2/M + 0.4k x 10/M                                                                                                                      |
| Cost per Ask, Luna or Haiku 5.5                         | $0.0005 + $0.0002 = **$0.0007**                                                                                  |                                                                                                                                               |
| Cost per Ask, Gemini                                    | not in repo (formula above)                                                                                      |                                                                                                                                               |
| Cost per Ask, local llama                               | $0 (but see F2, F4, F5)                                                                                          |                                                                                                                                               |
| **Per hour at 6 Asks/hour**                             | Sol / Sonnet **$0.084**; Luna / Haiku **$0.0042**; Gemini not in repo; local $0                                  | 6 x per-Ask                                                                                                                                   |
| Counterfactual: no cap (whole transcript)               | hour 1 about $0.12/h, hour 2 about $0.26/h on Sol / Sonnet (input grows 200 tok/min)                             | shows what the cap buys: 1.4x then 3.1x                                                                                                       |
| Notes/history term                                      | each +10k tokens of notes+history adds $0.020/Ask on Sol / Sonnet, more than the whole transcript                | uncapped, F8                                                                                                                                  |
| Tool loop worst case                                    | x5 on input: about $0.07/Ask on Sol / Sonnet                                                                     | `@tanstack/ai` 0.64.1 `maxIterations(5)` (`node_modules/.bun/@tanstack+ai@0.64.1.../activities/chat/index.js:215`), usage summed per ADR-0041 |
| Cache saving, if it hit                                 | Sol: 0.9k x ($2-$0.10)/M = $0.0017/Ask, about 12%; Anthropic multipliers: not in repo                            | caching never verified, ADR-0007                                                                                                              |
| Explain                                                 | about one more Ask (replays the whole prompt + answer, effort `medium`): about $0.014+                           | `ask-session.ts:710-724`                                                                                                                      |
| Digest at 2 h, cloud                                    | input about 24k tokens: Sol / Sonnet about $0.051; Luna / Haiku about $0.0026; up to 3x on retries               | `digest.ts:102-113,235-247`                                                                                                                   |
| Recap from scratch at 2 h                               | about 6 chunks of 16k chars, about 27k tokens in, 1.8k out: Sol / Sonnet about $0.07; default mode is local = $0 | `recap-session.ts:146`, `recap.ts:32`; default `docs/.../settings-and-memory.mdx:33`                                                          |
| Whole 2 h call, Sol / Sonnet                            | 12 Asks x $0.014 + digest $0.051 = about **$0.22** (excl. thinking, images, tool loops)                          |                                                                                                                                               |

Local n_ctx 8192 budget: 0.9k system + 4.0-5.0k transcript (16k chars; Spanish upper end) + 0.1k question leaves about 2.2-3.2k tokens for notes + history + the answer.

## 3. Findings

### F1 - Middle of the call silently disappears from every Ask

- **Severity:** high (wrong or empty-handed answers in a long call; no crash)
- **Status:** CONFIRMED (code reading)
- **Where:** `packages/overlay-core/src/bounded-transcript.ts:142` `if (checkpoint) turns = turns.filter((turn) => turn.endMs > checkpoint.coverageEndMs);` then `:144-148` `turns = turns.filter((turn) => turn.endMs >= lastEnd - options.windowMs);` then `:149` `maxTurns`. Omission is only a count: `:194-198`. Recap is manual: `main/ipc/recap.ipc.ts`, nothing schedules it.
- **Failure scenario:** (a) No Recap pressed: at minute 60 the model sees only minute 45-60 (or the last 40 turns, which in a lively two-way conversation is often under 10 minutes). A question about minute 10 is unanswerable and the model is told only "N turns omitted". (b) Recap pressed at minute 30, Ask at minute 70: the model gets recap(0-30) + speech 55-70. Speech from minute 30-55 is in neither: the window filter is applied on top of the checkpoint filter. The checkpoint was meant to avoid this ("recap plus only the speech after it", `ask-session.ts:314-319`) but the 15-minute window still cuts the post-recap speech.
- **Suggested fix:** when a checkpoint exists, drop the time window and fill the budget newest-first from the checkpoint to now, bounded by `maxChars` (and `maxTurns`). Optional second step: an automatic rolling Recap when un-recapped speech older than the window exceeds about 8k chars, run on the cheapest mode. Gain: no silent hole; per-Ask tokens stay capped (16k chars) either way. Extra cost of auto-recap: about $0.003 per incremental recap on Haiku or Luna, $0 local.

### F2 - Digest of any call longer than about 30 min cannot fit the local model

- **Severity:** critical for the default configuration (local-llama is the default mode, ADR-0018): the post-call memory step fails for every long call
- **Status:** CONFIRMED for the uncapped input and the 8192 limit; HYPOTHESIS for llama-server's exact reply to an oversize prompt
- **Where:** `packages/overlay-core/src/digest.ts:236` `const transcript = buildDigestTranscript(events);` with no cap or chunking (`:102-113`); `main/reasoning/local-reasoning.ts:60` `contextSize: 8192,` (comment `:57-59`: every catalog model runs at this size); `main/reasoning/local-provider.ts:72-79` posts the whole message list with no `max_tokens`.
- **Failure scenario:** 6.5k tokens of transcript is about 4.8k words, about 32 min of speech at 150 wpm. A 2 h call is about 24k tokens (about 30k in Spanish), 3-4x the context. The request either errors (`LOCAL_SERVER_ERROR_MESSAGE` via `local-provider.ts:88,110`, status != 200) or is truncated; after 3 failed attempts (`digest.ts:80`) the session sits as `failed` with a generic message that does not name the cause. Nothing is added to `history.md`, so the profile never learns from long calls.
- **Suggested fix:** build the digest from the latest Recap text plus the turns after its coverage, chunked with the existing `chunkTurns(…, 16_000)` / `recapUserContent` machinery (same pipeline as `recap-session.ts:146-235`), or simply run a Recap first and digest the recaps. Gain: digest input drops from about 24k to about 1-5k tokens per call, works at n_ctx 8192, and is cheaper in cloud.

### F3 - Cloud digest: one 25-30k-token request under a 60 s / 120 s deadline, effort unset

- **Severity:** medium (cost and failure risk, post-call)
- **Status:** HYPOTHESIS (needs a live measurement)
- **Where:** `digest.ts:69-70` `DIGEST_FIRST_CHUNK_TIMEOUT_MS = 60_000` / `DIGEST_OVERALL_TIMEOUT_MS = 120_000`; the request at `:243-249` sets no `reasoningEffort`, so Sonnet 5.5 runs at its default `high` (`main/ai/anthropic-provider.ts:114-120`, ADR-0040 context). ADR-0040's Digest row (90 s / 300 s, effort `medium`) is not implemented (ADR status line).
- **Failure scenario:** at 2-3 h the prompt is 25-40k tokens; a thinking model at `high` may stay silent past 60 s, the attempt is aborted and still billed for input (about $0.05 on Sol / Sonnet each), 3 attempts, then `failed`. Worst case 3 x $0.05 for no result.
- **Suggested fix:** fix with F2 (smaller input). Independently, implement ADR-0040's Digest row. Gain: removes the timeout class.

### F4 - Local Ask breaks when the profile is large, and only from about minute 15

- **Severity:** high (Ask failure on the default mode; confusing because it worked earlier in the same call)
- **Status:** HYPOTHESIS (token counts estimated; llama-server behaviour not run)
- **Where:** stable prefix has no cap: `ask-session.ts:282-312` (all notes + full history), `packages/overlay-core/src/profile.ts:243-262`; context `local-reasoning.ts:60`; history keeps 20 digests (`digest.ts:82`). Transcript reaches its 16,000-char cap after about 15 min of speech (`bounded-transcript.ts:51`).
- **Failure scenario:** profile with about 5k tokens of notes+history works at minute 5 (transcript 1k tokens, total 7k) and overflows at minute 15-20 (0.9k + 5k + 4-5k = 10-11k > 8192). Result: `local-provider.ts` SSE error or non-200, shown as "local server error"; the same Ask text works in a fresh session.
- **Suggested fix:** budget the stable prefix (cap notes+history at about 1,500 tokens for local, truncate oldest history first, log `systemPromptChars` is already there at `ask-session.ts:392`) and make the transcript budget a function of `n_ctx` minus prefix minus answer reserve. Gain: deterministic fit on local.

### F5 - Local model is cold-started for every Ask, and Asks queue behind Recap/digest chunks

- **Severity:** medium
- **Status:** HYPOTHESIS for the latency numbers (code path CONFIRMED)
- **Where:** `main/reasoning/local-reasoning.ts:52` `server = await (options.startServer ?? startLlamaServer)({…})`, `:77` `await server?.stop()`; queue `:21,44,47`; local first-chunk deadline 90 s includes the model load and the queue wait (`ask-deadlines.ts:12`, `provider-stream.ts` default). Recap runs one provider call per chunk (`recap-session.ts:181-196`), each taking the slot.
- **Failure scenario:** every Ask pays model load + full-prompt prefill with no KV reuse (the stable prefix can never be cached because the server dies). During a multi-chunk local Recap (6 chunks at 2 h), an Ask waits for the current chunk (up to its 120 s overall) inside its own 90 s first-chunk window and can time out ("did not respond in time") while the recap is healthy. A 6-chunk recap also dies entirely if any chunk fails (`recap-session.ts:209-217`).
- **Suggested fix:** keep the server warm for the session with an idle timeout (for example 5 min), reuse llama.cpp prompt cache for the stable prefix, and give Ask queue priority over Recap chunks. Gain: Ask latency drops to prefill of the suffix only; no queue timeouts.

### F6 - Quit or crash mid-call leaves the session open forever: no close, no digest

- **Severity:** medium (data kept, memory lost)
- **Status:** CONFIRMED (code reading); consequences on the History UI not checked
- **Where:** `main/index.ts:979-990` `will-quit` aborts Ask/Recap/digests and stops the engine but never calls `sessionManager.closeSession()` (only `main/ipc/session.ipc.ts:170` does). `SessionManager.current` starts `null` (`session-manager.ts:399`). `resumePendingDigests` only looks at `digest.status === "pending"` (`session-manager.ts:524-557`); an open session is `endedAt: null`, `not-started` (`packages/overlay-core/src/session-store.ts:160,89`), so it is skipped.
- **Failure scenario:** app update, crash, force quit or OOM at hour 2: `events.jsonl` is intact (append-only) but no `endedAt`, no `transcript.md`, no digest; a long call's learning is lost.
- **Suggested fix:** on startup, sweep sessions with `endedAt === null` that are not current: set `endedAt` to the last event time and mark digest `pending` (the existing resume path then runs it). Optionally call `closeSession()` in `will-quit`. Gain: no lost digests.

### F7 - Nothing prevents the machine from idle-sleeping during a long call

- **Severity:** medium (silent loss of transcript after N idle minutes; mic-only or in-person meetings are most exposed)
- **Status:** HYPOTHESIS (absence CONFIRMED by grep: no `powerSaveBlocker` anywhere in `main/`; whether macOS sleeps depends on audio-output assertions of the call app)
- **Where:** `main/ipc/power-events.ts:26-36` handles suspend/resume (closes audio, rebuilds a second after wake) but never blocks sleep.
- **Failure scenario:** laptop on battery, in-person meeting captured by mic only, no keyboard input for the display/system sleep timer: capture stops until wake; the hole is recorded as `context-stalled` gap but the audio is gone.
- **Suggested fix:** `powerSaveBlocker.start("prevent-app-suspension")` while a session is active, stopped on close. Gain: no idle-sleep holes; costs battery during a session by design.

### F8 - The stable prefix is uncapped and rides on every Ask

- **Severity:** medium (cost, and it also drives F4; does not grow with call length but with profile age)
- **Status:** CONFIRMED (no cap in code); size HYPOTHESIS
- **Where:** `ask-session.ts:282-312`, `profile.ts:243-262`, `digest.ts:82` (20 digests of 10-15 lines).
- **Failure scenario:** a profile used for 20 sessions carries about 3-6k tokens of `history.md` in every Ask in addition to its notes. At 6 Asks/hour that is $0.04-0.07/h on Sol / Sonnet extra, and always in the prompt even for a "what did they just say" question.
- **Suggested fix:** token budget for the prefix (history first-in-first-out, notes truncated with a marker, warn in Settings). Gain: bounds the largest uncapped input term.

### F9 - Prompt caching probably does not pay at 10-minute Ask spacing, and may cost a write premium

- **Severity:** low-medium (cost model assumption)
- **Status:** HYPOTHESIS (relies on provider TTL/pricing that is not in the repo; ADR-0007 says caching never verified)
- **Where:** `main/ai/anthropic-provider.ts:134-136,202` marks the system prompt `cache_control: { type: "ephemeral" }` on every request. Ephemeral entries default to a short TTL (5 min per Anthropic's public docs, not in repo) and a minimum cacheable length (not in repo).
- **Failure scenario:** at 6 Asks/hour (about 10 min apart) the entry expires between Asks: every Ask would pay a cache-write surcharge on the prefix and never read it. With a prefix under the provider minimum, no cache and no surcharge. OpenAI and Gemini caching are implicit and TTL-based too; none was ever measured (`docs/adr/0007-prompt-caching-verify-dont-assume.md:Amendment`).
- **Suggested fix:** do not claim caching in any cost model; measure `cachedTokens` / `cacheWriteTokens` from the existing `ask.finished` log (`ask-session.ts:469-481`) over a real call, then decide (1 h TTL, or only mark the breakpoint when the previous Ask was under the TTL ago).

### F10 - No output-token cap on live Ask

- **Severity:** low-medium (cost and latency tail)
- **Status:** CONFIRMED (no `maxTokens` passed); impact HYPOTHESIS
- **Where:** `main/ai/chat-provider.ts:287-296` (`chat({…})` has no `maxTokens`); Anthropic adapter then defaults `max_tokens` to the model ceiling, 64k fallback (`@tanstack/ai-anthropic` 0.19.4 `model-meta.js:556-559`); no `maxOutputTokens` in `gemini-text-adapter.ts` either. Only the 120 s overall deadline bounds it (`ask-deadlines.ts:13`).
- **Failure scenario:** a rambling answer at about 80 tok/s for 120 s is about 9.6k output tokens, about $0.096 on Sol / Sonnet, about 7x a normal Ask, while the person is mid-call.
- **Suggested fix:** pass a live-Ask ceiling (2,048-4,096, leaving room for thinking tokens; the `length` handling already exists, `chat-provider.ts:57-61`). Gain: bounds worst-case cost and time.

### F11 - Screenshot memory: full-resolution base64 in the renderer per image, several transient copies in main, nothing ever deleted

- **Severity:** medium (renderer memory and disk grow with screenshots; sibling audit covers continuity)
- **Status:** CONFIRMED for the data flow; sizes HYPOTHESIS (PNG size depends on content and display)
- **Where:** `renderer/src/features/thread/screenshot-image.tsx:31-34` `window.api.thread.getScreenshot(imageRef).then(… setDataUrl(result))` for every `screen` row and attached screenshot; `main/thread/screenshot-store.ts:94-95` `readFile` + `buffer.toString("base64")`; `ask-session.ts:359-370` regex-parses the data URL (`:143-151`, a second copy) and `Buffer.from(…, "base64")` only to measure bytes (a third copy); the base64 string is then in the provider request body. `main/capture/screenshot-capture.ts:60` `toPNG()` at the display's DIP size; no retention code exists for `screenshots/` or `evidence/` (grep found none).
- **Failure scenario:** 30 screenshots over 3 h at 1-5 MB each: 40-200 MB of strings held in the panel renderer plus decoded bitmaps, and each Ask transiently allocates about 4x the PNG size in main (a 5 MB PNG is about 20 MB peak). Disk grows 30-150 MB per long session. Upload time of a 5 MB image on a congested uplink also eats the 6 s per-model budget (F13).
- **Suggested fix:** write a small JPEG/WebP thumbnail (about 480 px) at save time and render that in the timeline; send the provider a downscaled JPEG (providers resize large images anyway); compute `imageBytes` from base64 length. Gain: renderer memory about 10-20x lower, faster uploads.

### F12 - State broadcast and re-render at 1 Hz (and 10 Hz meter) for the whole call

- **Severity:** low
- **Status:** CONFIRMED
- **Where:** `main/transcription/transcription-service.ts:838-853` `reportCaptureState` ends with an unconditional `this.emit()`; the capture heartbeat is `heartbeatMs: 1_000` (`capture-engine.ts:306,458`); `main/ipc/transcription.ipc.ts:115,160` sends to every window; `renderer/src/features/transcription/use-transcription-state.ts:43-46` `setState(next)` with a new object. Meter: `capture-engine.ts:1314` every 100 ms, `publish` always creates a new snapshot (`:395-398`).
- **Failure scenario:** 7,200 state broadcasts per window per 2 h (about 28,800 with four windows) and 72,000 meter publishes, each a React re-render of the widget and status line even when nothing changed. Bytes are small; it is wasted work and wakeups on a laptop for 3 hours.
- **Suggested fix:** emit only on a changed value (shallow compare in `reportCaptureState` and `publish`), send to windows that subscribe. Gain: roughly 99% fewer wakeups.

### F13 - 6 s per-model budget with a growing prompt and screenshot uploads

- **Severity:** low-medium
- **Status:** HYPOTHESIS (measure with `provider.fallback` logs)
- **Where:** `chat-provider.ts:75-81` `effort === "low" ? 6_000 : 20_000`; fallback loop `:464-519` (`withinBudget` at `:493`); ADR-0040 (proposed, not implemented) keeps 6 s / floor 8 s.
- **Failure scenario:** input grows from about 1.5k tokens at minute 2 to about 5k at minute 15 and then stays flat, so first-token latency rises during the first 15 min and plateaus. Any Ask whose primary model is silent for 6 s is aborted and re-sent to the fallback (Haiku / Luna / Flash-Lite), so later asks in the call are more often answered by the weaker model, and the aborted attempt may still bill its input. A screenshot Ask on a saturated uplink (the call itself is using it) can spend the 6 s on upload.
- **Suggested fix:** measure first. If fallbacks rise with transcript size, raise the primary budget when the request carries an image or is over about 4k tokens.

### F14 - Cutoff uses the wall clock; speech timestamps use the audio clock

- **Severity:** low
- **Status:** HYPOTHESIS (needs a clock step or a long-drift measurement)
- **Where:** cutoff `capture-engine.ts:1494` `atEpochMs: deps.now()`; speech `t` = per-rig anchor + frame count (`capture-engine.ts:490-492,676`), never re-anchored; filter `bounded-transcript.ts:90` `event.t <= cutoffMs`.
- **Failure scenario:** if the system clock steps back by D (manual change, VM resume, NTP step after sleep), all later speech stays D ahead of `Date.now()` and every later Ask drops the last D of speech for the rest of the call. Normal oscillator drift (tens of ppm) is under 1 s per 3 h and only trims the last second.
- **Suggested fix:** derive `atEpochMs` from the same rig clock (`clockOriginMs + lastFrameIndex x frame`), which the cutoff already carries as `lastFrameIndexByChannel`.

### F15 - One malformed line in `events.jsonl` makes every read throw for the rest of the call

- **Severity:** low (no trigger found)
- **Status:** HYPOTHESIS
- **Where:** `packages/overlay-core/src/event-log.ts:192,204` throws `corrupt JSON on line N` / `does not match a known SessionEvent shape` for any non-final bad line; callers: `ask-session.ts:295`, `thread.ipc.ts:125`, `recap-session.ts:107`.
- **Failure scenario:** a speech event with a non-finite `durationMs` serialises as `null` and fails `isValidSessionEvent` (`event-log.ts:75-76`); from then on every Ask, thread seed and recap in that session fails. No code path producing such a value was found.
- **Suggested fix:** skip and count bad middle lines in the live read path instead of throwing (keep strict mode for tests). Gain: one bad event cannot brick a 2-hour session.

### F16 - An Ask waiting on the pending-speech dialog has no timeout

- **Severity:** low
- **Status:** CONFIRMED
- **Where:** `ask-session.ts:237` `await deps.prepareContext.awaitDecision(askId, signal)` with no deadline; the dialog loop `:209-250`.
- **Failure scenario:** person asks, steps away, comes back an hour later: the run, its controller and its decision resolver are still held until session close. Not a leak by count (one per unanswered Ask), but the answer would then be built on the old cutoff.
- **Suggested fix:** auto-cancel after about 60 s, or auto-proceed.

## 4. Optimisation opportunities, ranked by gain / effort

1. **Fix the window-after-checkpoint filter (F1).** Few lines in one pure function plus tests. Removes a silent quality hole; tokens stay capped.
2. **Digest from recaps (F2/F3).** Medium effort, reuses `chunkTurns`/`recapUserContent`. Digest input 24k -> 1-5k tokens, works on local, cheaper in cloud.
3. **Cap the stable prefix (F8/F4).** Small. Bounds the only uncapped input term; makes local deterministic.
4. **Sweep open sessions on start (F6).** Small. Recovers digests after quit or crash.
5. **Output ceiling on live Ask (F10).** One parameter per provider. Bounds worst-case cost and time.
6. **Screenshot thumbnails and downscaled provider image (F11).** Medium. Renderer memory and upload time.
7. **Change-only state emits (F12).** Small. Fewer wakeups for 3 hours.
8. **Warm local server per session plus prompt cache (F5).** Medium. Biggest local latency gain.
9. **Automatic rolling Recap (F1 second step).** Medium, adds about $0.003 per recap on a cheap model; turns the current "recent + nothing" into the intended "recent + earlier digest".
10. **`powerSaveBlocker` while a session is active (F7).** Small.
11. **Measure caching (F9) before building anything on it.** Zero code: read `cachedTokens` / `cacheWriteTokens` from `ask.finished`.

## 5. Verified OK

- Per-Ask transcript is flat after minute 15 and never carries earlier answers: `bounded-transcript.ts:49-52,149-152,160-173`; single user message `ask-session.ts:375`.
- Stable-prefix-first ordering holds and the prefix has no clock or conversation input: `packages/overlay-core/src/payload.ts:72-101`.
- Screenshots are not held in main between Asks (read on demand, `screenshot-store.ts:94-95`) and events carry only the relative ref (`thread.ipc.ts:108`); the image is attached only when the request names an `imageRef` (`ask-session.ts:347,358`).
- Persistence is append-only; no whole-file rewrite; `session.json` written only at create/close/digest: `event-log.ts:132-139`, `session-store.ts:168-172`. Size at 2 h is about 0.2-0.4 MB (about 700 speech events of about 260 B; repo's own figure is about 44 KB/h, `docs/execution-plan.md:491`).
- Transcription memory is bounded: queue of 20 (`transcription-service.ts:249,821-831`), `recentThem` windowed (`:1034`), `seen`/`outstanding` sets hold only integers (`:819-820`, about 1-2k entries at 2 h).
- Ask closures cleaned: `controllers`/`decisions` deleted in `finally` (`main/ipc/ask.ipc.ts:381-382`); abort listeners removed (`main/ai/provider-stream.ts:93,145`); the timer in `withDeadlines` disarmed in `finally` (`packages/overlay-core/src/stream-deadlines.ts:123-131`).
- IPC subscriptions return removers and are used: `preload/index.ts:148-152`, `use-thread-events.ts:42-45`, `use-transcription-state.ts:47-50`. No `requestAnimationFrame` in non-test code (grep).
- Thread broadcast is one event, not the transcript (`thread.ipc.ts:56-71`); streamed deltas are batched at 50 ms and sent to the panel only after the first event (`ask.ipc.ts:106,303-311,334-337`).
- Thread DOM: about 200-400 merged rows at 2 h (60 s soft / 120 s hard speech span, `packages/overlay-core/src/thread-view.ts:40-41`), leaf rows are memoised by value; per-event work is a sort and a pass over a few thousand events. Not virtualised, but not a problem at this size (estimate; matches `docs/progress.md:2333-2337`).
- Logs: bounded queue 1,000, 5 MB rotation, 7-day prune, production level `info`: `file-sink.ts:12-16`, `observability/install.ts:27-31`. Estimated about 0.4 MB of segment-scoring lines per 2 h.
- Sleep/wake: capture is rebuilt on resume: `main/ipc/power-events.ts:26-36`. Timer deadlines use Node timers.
- Evidence snapshot is written before the `ask` row, and a failed write only drops `evidenceRef` (`ask-session.ts:540-563`); cost is one file per Ask (about prefix + 16 KB), a few MB per long call.
- Usage is summed over every tool turn (ADR-0041): `chat-provider.ts:379`.

## 6. Open questions for the reviewer

1. Is a rolling automatic Recap in scope? F1's second step and F2 both lean on it; today Recap is a button, and its default mode is local.
2. Which mode do long calls actually run in? If mostly cloud, F2/F4/F5 drop in priority and F3/F9/F10 rise.
3. How large are real profiles (notes + `history.md`)? Measure `systemPromptChars` from `ask.started` logs (`ask-session.ts:392`) on the owner's machine.
4. What does llama-server do with a prompt over `-c 8192` in the pinned build (HTTP 400, SSE error, or context shift/truncation)? Needs one live run; it decides whether F2/F4 fail loudly or degrade silently.
5. Does prompt caching hit at all? Needs one live call per provider with 3 Asks 2 min apart and 3 Asks 10 min apart; compare `cachedTokens` and `cacheWriteTokens` in `ask.finished`.
6. Real tokens per char for Spanish on each tokenizer (affects the 16,000-char cap and the local budget). Count via `inputTokens` in `ask.finished` against `userMessageChars`.
7. Real PNG sizes from `captureScreenshot` on the owner's displays (F11) and renderer heap after 30 screenshots (DevTools memory snapshot).
8. Does a lively two-way conversation hit the 40-turn cap before the 15-minute window? Compare `transcriptTurns` / `transcriptOmitted` in `ask.started` logs (`ask-session.ts:394-395`) over a real call.
9. Does macOS keep the machine awake during a mic-only meeting on battery (F7)? One 30-minute idle test.
10. Does the overlay window (capture owner) get background-throttled when occluded for more than 5 minutes (Chromium timer throttling affects the heartbeat and watchdog `setInterval`s, `capture-engine.ts:458,906`; not `backgroundThrottling: false` on the overlay, `main/overlay/overlay-window.ts:106-112`)? Not examined live; HYPOTHESIS only.
11. Is provider-side resizing of large screenshots enough, or do Anthropic/OpenAI per-image size limits reject large PNGs from 4K displays? Not in the repo.
12. Local transcription + local LLM at the same time: does loading the LLM per Ask make the transcription queue overflow (gap events at the moment of an Ask)? Compare `transcription.gap` with `local.starting` / `local.ready` timestamps in one log.

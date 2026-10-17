# Audit — Live session during long calls: dangers, memory, tokens (2026-10-17)

**Branch** `feat/home-v2-design` · **Head** `9160a77` · **Status of this document:** reviewed
**Method.** A Sonnet subagent read the code and drafted findings and a cost estimate
(`raw/live-long-calls.md`); Fable re-read every cited line for the high and medium findings and
confirmed them. Nothing was run. All token counts and costs are estimates; the app logs real
usage per Ask (`ask.finished`: `inputTokens`, `cachedTokens`, `reasoningTokens`), which is what
to measure before acting on any number here.

## Verdict in one minute

- **Per-Ask token use does not grow with the call.** The transcript sent per Ask is capped at
  15 minutes / 40 turns / 16 000 chars and earlier answers are never re-sent, so an Ask at hour 3
  costs the same as one at minute 20. The only uncapped input is the profile material (notes +
  `history.md`), which grows with profile age, not call length.
- **The middle of a long call silently disappears from every Ask.** With a manual Recap, the
  15-minute window is applied on top of the recap checkpoint, so a Recap at minute 30 and an Ask
  at minute 70 gives the model recap(0–30) + speech 55–70 and nothing for 30–55 (F1). Without a
  Recap, the model sees the last 15 minutes and a count of omitted turns. Nothing schedules a
  Recap.
- **The end-of-call digest cannot fit the default local model for calls over ~30 minutes.** It
  sends the entire transcript in one request and the local server runs at a fixed 8192-token
  context; after three failed attempts the session is `failed` and `history.md` learns nothing
  (F2). On cloud the same request runs under 60 s / 120 s deadlines with the provider's default
  effort (F3).
- **Quit, crash or an app update mid-call never closes the session**, so no digest is produced for
  the longest calls (F6); nothing prevents idle sleep during a mic-only meeting (F7).
- Memory in main and renderer is otherwise bounded (queue of 20 segments, append-only event log,
  listeners cleaned up, a few hundred merged thread rows after 2 h). Screenshots are the one
  growing term: full-resolution base64 per image in the renderer, PNGs never deleted (F11).

## How it works today (verified)

| Step           | Where                                                           | Constant                                                                                                               |
| -------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Segments       | `packages/overlay-core/src/vad.ts:101-109`                      | max 12 s, 560 ms silence, 250 ms pre-roll                                                                              |
| Main queue     | `main/transcription/transcription-service.ts:249`               | 20 segments; overflow becomes a `gap` event                                                                            |
| Event log      | `packages/overlay-core/src/event-log.ts`                        | append-only JSONL; broadcast one event, not the transcript                                                             |
| Ask reads      | `main/ai/ask-session.ts:294-296`                                | whole `events.jsonl` each Ask                                                                                          |
| Transcript cap | `packages/overlay-core/src/bounded-transcript.ts:44-54,136-152` | 15 min back from the last turn, 40 turns, 16 000 chars, echo excluded                                                  |
| Checkpoint     | `bounded-transcript.ts:142` then `:144-148`                     | recap filter, **then** the time window                                                                                 |
| Prompt         | `ask-session.ts:282-312`, `payload.ts:72-101`                   | stable prefix (core + profile + all notes + full history + checklist, no cap) → transcript → screenshot ref → question |
| Request        | `ask-session.ts:372-379`                                        | one system prompt + one user message, effort `low`; no `maxTokens` anywhere in `main/ai`                               |
| Deadlines      | `main/ai/ask-deadlines.ts:10-13`, `chat-provider.ts:75-81`      | first chunk 20 s cloud / 90 s local, overall 120 s, per-model budget 6 s at `low`                                      |
| Local llama    | `main/reasoning/local-reasoning.ts:52-80`                       | one `llama-server` started and stopped **per request**, `contextSize: 8192`, one slot                                  |
| Digest         | `packages/overlay-core/src/digest.ts:102-113,235-249`           | entire transcript, one request, 60 s / 120 s, 3 attempts, no effort set                                                |
| Persistence    | `evidence-store.ts`, `session-store.ts`                         | full system prompt + user text per Ask; `session.json` at start/close/digest only                                      |

## Worked cost estimate (2-hour call, estimates)

Assumptions: 150 words/min, 1.33 tokens/word (English; Spanish ~1.2–1.4× more), 400 output tokens
per Ask, no thinking, no screenshot, no tool loop, no cache hit, empty notes. Prices are only the
ones in the repo (ADR-0030, ADR-0031, `reasoning-selection.ts`): Sol / Sonnet 5.5 $2 in / $10 out
per M; Luna / Haiku 5.5 $0.10 / $0.50. Gemini pricing is not in the repo.

| Quantity                                      | Value                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------- |
| Whole transcript at 2 h                       | ~18 000 words ≈ 24k tokens                                            |
| Transcript per Ask after minute 15            | 3–4k tokens, flat                                                     |
| Stable prefix, empty notes                    | ~0.9k tokens (measured in a past build, `docs/progress.md:6491-6493`) |
| Stable prefix with 20 digests in `history.md` | +3k to +6k tokens                                                     |
| Input per Ask (basis)                         | ~5k tokens                                                            |
| Cost per Ask, Sol / Sonnet                    | ~$0.014                                                               |
| Cost per Ask, Luna / Haiku                    | ~$0.0007                                                              |
| Per hour at 6 Asks                            | Sol / Sonnet ~$0.084; Luna / Haiku ~$0.004; local $0                  |
| Counterfactual without the cap                | hour 2 would be ~3× hour 1 on input                                   |
| Each +10k tokens of notes/history             | +$0.02 per Ask on Sol / Sonnet, more than the whole transcript        |
| Digest at 2 h, cloud                          | ~24k tokens in: Sol / Sonnet ~$0.05, up to 3× on retries              |
| Whole 2 h call, Sol / Sonnet                  | ~12 Asks + digest ≈ $0.22                                             |

Local `n_ctx` 8192 budget: 0.9k system + 4–5k transcript + question leaves ~2–3k tokens for
notes, history **and the answer**.

## Findings

| ID               | Severity                             | Reviewer verdict                                   | Title                                                                                                                                                                  |
| ---------------- | ------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1               | high                                 | confirmed                                          | The 15-minute window is applied after the recap checkpoint: a hole in the middle                                                                                       |
| F2               | critical on the default (local) mode | confirmed input and limit; server reply unverified | Digest of a call over ~30 min cannot fit the 8192 context                                                                                                              |
| F4               | high                                 | hypothesis (counts estimated)                      | Local Ask breaks from ~minute 15 once a large profile + full transcript exceed 8192                                                                                    |
| F3               | medium                               | hypothesis                                         | Cloud digest: one 25–40k-token request, 60 s / 120 s, effort unset                                                                                                     |
| F5               | medium                               | code path confirmed                                | Local server cold-started per request; Asks queue behind Recap chunks                                                                                                  |
| F6               | medium                               | confirmed                                          | Quit/crash never closes the session; no digest                                                                                                                         |
| F7               | medium                               | absence confirmed                                  | No `powerSaveBlocker`                                                                                                                                                  |
| F8               | medium                               | confirmed                                          | Uncapped stable prefix (same as profiles F2)                                                                                                                           |
| F11              | medium                               | data flow confirmed                                | Screenshot memory and disk growth                                                                                                                                      |
| F9, F10, F12–F16 | low–medium                           | as in raw                                          | Caching unverified; no output cap; 1 Hz/10 Hz re-renders; 6 s budget vs growing prompt; wall clock vs audio clock; one bad event-log line; dialog wait without timeout |

### F1 — Hole in the middle after a Recap

- **Where:** `bounded-transcript.ts:142` (`turns.filter(endMs > checkpoint.coverageEndMs)`), then
  `:144-148` (`turns.filter(endMs >= lastEnd - windowMs)`), then `:149` (`maxTurns`). The
  omission is reported only as a count (`:194-198`). Recap is manual (`main/ipc/recap.ipc.ts`).
- **What fails:** Recap at 30, Ask at 70 → recap(0–30) + speech 55–70; minutes 30–55 are in
  neither. The checkpoint was meant to carry "recap plus only the speech after it"
  (`ask-session.ts:314-319`); the window defeats it. Without a Recap the model gets the last
  15 minutes only.
- **Fix:** when a checkpoint exists, skip the time window and fill the budget newest-first from
  the checkpoint, bounded by `maxChars` and `maxTurns`. Second step: an automatic rolling Recap
  on the cheapest mode when un-recapped speech older than the window exceeds ~8k chars.
- **Reviewer note:** confirmed by reading the function; it is a few lines in a pure function with
  existing tests.

### F2 — Digest cannot fit the local model

- **Where:** `digest.ts:236` (`buildDigestTranscript(events)`, no cap or chunking),
  `local-reasoning.ts:60` (`contextSize: 8192`, every catalog model), `local-provider.ts` posts the
  whole message list; `settings-and-memory.mdx` confirms `local-llama` is the default
  `reasoningMode`.
- **What fails:** ~6.5k tokens of transcript ≈ 32 minutes at 150 wpm. A 2 h call is 3–4× the
  context. After three attempts the session is `failed` with a generic message; nothing reaches
  `history.md`, so the profile never learns from long calls.
- **Fix:** build the digest from the latest Recap text plus the turns after its coverage, chunked
  with the existing `chunkTurns` / `recapUserContent` (`recap-session.ts:146-235`), or run a
  Recap first and digest the recaps. Input drops from ~24k to ~1–5k tokens.
- **Reviewer note:** llama-server's exact behaviour on an oversize prompt (400, SSE error, or
  silent truncation) was not run; either way the digest is wrong or absent.

### F4 — Local Ask fails mid-call with a large profile (hypothesis)

- **Where:** uncapped prefix (`ask-session.ts:282-312`), 8192 context, transcript reaching its cap
  after ~15 minutes (`bounded-transcript.ts:51`).
- **What fails:** a profile with ~5k tokens of notes + history works at minute 5 and overflows at
  minute 15–20; the same Ask works in a fresh session. Shown as a generic local server error.
- **Fix:** the prefix budget from the profiles audit (F2 there), and a transcript budget derived
  from `n_ctx` − prefix − answer reserve.

### F5 — Cold start per request on local

- **Where:** `local-reasoning.ts:52` (`startLlamaServer` per request) and `:77` (`stop()` in
  `finally`); one slot; local first-chunk deadline 90 s includes load and queue wait.
- **What fails:** every Ask pays model load + full prefill, no KV reuse; during a 6-chunk local
  Recap an Ask can time out while the recap is healthy.
- **Fix:** keep the server warm for the session with an idle timeout, reuse the prompt cache for
  the stable prefix, give Ask priority over Recap chunks.

### F6 — Quit or crash leaves the session open

- **Where:** `main/index.ts:979-990` (`will-quit` aborts Ask/Recap/digests and stops the engines,
  never `closeSession`); `session-manager.ts:524-557` (`resumePendingDigests` only looks at
  `digest.status === "pending"`; an open session is `not-started`).
- **Fix:** on startup, sweep sessions with `endedAt === null` that are not current: set `endedAt`
  to the last event time and mark the digest `pending`; optionally close in `will-quit`.

### F7 — No sleep prevention

- **Where:** grep for `powerSaveBlocker` in `main/` finds nothing; `power-events.ts` only rebuilds
  capture after wake.
- **Fix:** `powerSaveBlocker.start("prevent-app-suspension")` while a session runs. Whether macOS
  actually sleeps during a mic-only meeting needs one live test.

### F8 — Uncapped prefix

Same as profiles F2; one work item. Also drives F4 and the largest cost term.

### F11 — Screenshots

- **Where:** `screenshot-image.tsx:31-34` (full base64 per `screen` row and attached screenshot in
  the renderer), `screenshot-store.ts:94-95`, `ask-session.ts:359-370` (two extra copies per Ask,
  one only to measure bytes), no retention for `screenshots/` or `evidence/`.
- **Fix:** write a small JPEG/WebP thumbnail at save time for the timeline; send a downscaled JPEG
  to the provider; compute `imageBytes` from base64 length. Decide a retention rule.

### Lower items worth a line each

- **F10** no `maxTokens` on live Ask (`chat-provider.ts:287-298`): a 120 s ramble can be ~9.6k
  output tokens; pass a 2–4k ceiling.
- **F12** `reportCaptureState` always `emit()`s (`transcription-service.ts:838-854`) and the
  meter publishes a new snapshot at 10 Hz: ~7 200 broadcasts per window and ~72 000 renders per
  2 h with no new information. Emit on change only.
- **F9** Anthropic `cache_control: ephemeral` on every request with ~10-minute Ask spacing may
  pay write premiums and never read. Measure `cachedTokens` before building on caching
  (ADR-0007 never run).
- **F13** 6 s per-model budget at `low` effort with a prompt that grows to ~5k tokens by minute
  15 may push later Asks to the fallback model more often. Measure `provider.fallback` logs.
- **F14** cutoff uses `Date.now()`; speech timestamps use the audio clock. A backward clock step
  drops the last D of speech from every later Ask.
- **F15** one malformed middle line in `events.jsonl` makes every read throw for the rest of the
  session (`event-log.ts:192,204`). No producer found; skip-and-count in the live path.
- **F16** the pending-speech dialog wait has no timeout (`ask-session.ts:237`).

## Recommended order of work

1. F1: drop the window when a checkpoint exists (pure function + tests).
2. F2/F3: digest from recap + tail, chunked. Makes the digest work on local and cheaper on cloud.
3. F8/F4: prefix budget (shared with profiles).
4. F6: sweep open sessions at startup. F10: output ceiling. F7: `powerSaveBlocker`.
5. F11: thumbnails + downscaled provider image; retention rule.
6. F12: change-only emits. F5: warm local server. Rolling automatic Recap as the follow-up to F1.
7. F9: measure caching with the existing logs; no code until measured.

## Open questions for the owner

1. Is a rolling automatic Recap in scope? F1's second step and F2 both lean on it; Recap defaults
   to local, so it would cost $0 by default.
2. Which mode do long calls actually run in? If mostly cloud, F2/F4/F5 drop and F3/F9/F10 rise.
3. How large are real profiles? Read `systemPromptChars` from `ask.started` on the owner's machine.
4. What does llama-server do with a prompt over `-c 8192` in the pinned build? One live run.

## Not verified (needs a live run)

- Prompt-cache hits per provider (`cachedTokens` at 2-minute vs 10-minute spacing).
- Tokens per character for Spanish on each tokenizer.
- Renderer heap after 30 screenshots; real PNG sizes on the owner's displays.
- Whether macOS sleeps during a mic-only call on battery.
- Whether the hidden overlay is background-throttled after 5 minutes (see the Parakeet
  performance audit, F10 there).

Raw findings, full cost table and "Verified OK": `raw/live-long-calls.md`.

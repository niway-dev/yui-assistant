# ADR 0027 — A provider error is logged raw before it is made friendly

- **Status:** accepted by the product owner (2026-09-29). **Implemented** (committed; the
  working-tree wording was written before the commit). Verified live: the log records written on 2026-09-28
  carry the provider's real error (see Context).
- **Date:** 2026-09-29 (incident 2026-09-25)
- **Amends:** ADR-0013 (structured local logging). This ADR closes a gap between
  that ADR's intent and what the Gemini path actually wrote to the log.

## Context

ADR-0013 made `<userData>/logs/desktop-<date>.jsonl` "the artifact a person hands
to a developer". The composer cleanup plan (PR 1, decision 4, quoted in
`ask-bubble.tsx`) split a failed Ask into two audiences: "human message on the
row, technical detail in the JSONL log only".

The Gemini path kept the first half of that and lost the second. When a request
fails, `GeminiTextAdapter.chatStream` passes the error through
`friendlyGeminiError()`. That function recognises a `429` and turns it into a
retry hint. Everything else becomes "Gemini is unavailable right now. Try again
in a moment." The friendly string was the only thing to go further:

- `ask-session`'s own `ask.failed` record logged that string, not the cause.
- The adapter also called `@tanstack/ai`'s `logger.errors`, but that logger is not
  wired to this app's file sink, so nothing it received reached the JSONL.
- The row shows neither. `ask-bubble.tsx` renders the generic
  `thread.outcomeError` ("Something went wrong.") and the stage it happened in.

On 2026-09-25, after ADR-0026 fixed the `404` for a retired model, Asks still
failed about 750 ms in. The whole diagnostic record was:

```
error  phase:"provider"  "Gemini is unavailable right now. Try again in a moment."
```

That record could not be told apart from a bad key, a rejected tool schema, a
quota limit or an outage. We tried to recover the cause out of band, with a
throwaway script that decrypts the stored key through `safeStorage` and calls the
API directly. It stopped at a macOS Keychain prompt and was abandoned. Needing
the user's keychain to read a log is the problem this ADR removes.

With the change below, the next attempts on 2026-09-28 logged the real cause on
their first occurrence:

> `503 UNAVAILABLE` — "This model is currently experiencing high demand. Spikes in
> demand are usually temporary. Please try again later."

That day's log holds eight `gemini.chatStream` records. All eight are 503s, and
no successful Gemini completion was recorded. The log does not show which feature
made those calls. It holds nothing besides those eight records, three
`app.started` and one `transcription.ready`. There is no `ask.started`,
`recap.started` or `explain.started`, even though `ask-session.ts` and
`recap-session.ts` both log one before calling the provider. Why is not
established. See Consequences.

## Decision

**The raw provider error is logged at the point where it is caught, before
anything makes it friendly.** In `gemini-text-adapter.ts`, the `catch` in
`chatStream` calls:

```ts
logError("gemini.chatStream", error, { model: this.model });
```

This goes through this app's own `observability/log`, not `@tanstack/ai`'s
logger. It runs before `friendlyGeminiError()`, which is left unchanged.

This is the pattern the hub already documents for backends: structured logging
keeps internal error detail, and user-facing responses never carry it. See
[error-handling-overhaul](https://github.com/csdev19/general-knowledge/blob/main/error-handling/error-handling-overhaul.md).
This ADR records only how this product applies it on the provider boundary.

## What stays true

- **The row never shows the raw message.** `ask-bubble.test.tsx` ("never the
  provider's raw message") still holds. The only surface that shows provider text
  on purpose is still Settings → Reasoning → **Test**, a deliberate diagnostic
  that a person runs themselves.
- **Redaction still applies.** `logError` runs the message and stack through
  ADR-0013's `redactMessage`: home paths are replaced and lengths are capped. The
  message is the provider's error, not user content. The request body is not
  logged.
- **Only fields in the redaction vocabulary survive as strings.** An earlier
  draft of this change also passed `provider: "gemini"`. That key is not in the
  vocabulary, so the record carried `providerChars: 6`. The field was dropped:
  `fn` already names the provider.

## Alternatives rejected

- **Show the raw message on the row.** This is rejected by the composer cleanup
  plan's split and by the product itself. It is a live-call overlay, and a
  provider JSON dump in front of the person you are talking to is a failure of
  its own.
- **Make `friendlyGeminiError` preserve the raw text inside the message it
  returns.** Rejected because that string travels to the renderer. The two
  audiences need two values, not one value carrying both.
- **Wire `@tanstack/ai`'s logger to the file sink.** This would work, but it is a
  broader change. It routes every one of that library's log channels, including
  per-chunk `provider` logging, into a file whose contract is "structure, never
  content". It can be decided on its own merits, and this fix does not need it.

## Consequences

- A provider failure can now be diagnosed from the JSONL alone. The record's `fn`
  is `gemini.chatStream`, and its `model` field names the model that was asked.
- By the code, a failed Ask writes two records: the raw one from the adapter, and
  the existing friendly `ask-session:ask.failed` one, which carries the `askId`
  and the phase. The adapter does not receive `askId`, so the raw record cannot
  name the Ask it belongs to. **2026-09-28 showed what that costs.** Eight raw
  records arrived with no feature-level record next to them, so the log could
  give the cause (overload) but not the caller. Timestamp and pid are the only
  link, and there was nothing for them to link to.
- **Open problem, not decided here: provider overload has no fallback.** A `503`
  is mapped to "Gemini is unavailable right now", which is accurate. Nothing
  retries it, and nothing falls back to another model or to local reasoning. On
  2026-09-28 that meant no Gemini call succeeded all day.
  **Decided 2026-09-30 in ADR-0026's amendment:** a retired, overloaded or
  rate-limited model now falls back to the next model in a chain before anything
  has streamed. Falling back to local reasoning is still open. A retired model
  also gets its own message instead of "Try again in a moment".

## Non-goals

- Retry or backoff on `503`. (Model fallback was decided later, in ADR-0026's
  2026-09-30 amendment.)
- Showing a distinct message for "overloaded" as opposed to "unavailable" on the
  row.
- Passing a correlation id (an `askId` or a recap id) into the adapter. This is
  the known gap above. It is left out only because it touches the `ProviderPort`
  contract in `overlay-core`, not because it is unimportant.
- Explaining why 2026-09-28 has no feature-level start events. That is a separate
  observability question, and a matter of fact, not something to decide.
- Changing `local-provider.ts`, the local reasoning path. It has its own error
  handling and was not part of this incident.

## Reopen when

- A provider failure again reaches the log as only its friendly form. That would
  mean a new provider or a new code path skipped this rule.
- `@tanstack/ai`'s logger gets wired to the file sink. This call would then be a
  duplicate and should be removed.
- A raw provider record again cannot be traced to its caller while diagnosing a
  real incident. That is the trigger for adding the correlation id.
- `503`s turn out to be frequent enough to decide the fallback question above.
  That decision belongs in its own ADR, and this one would link to it.

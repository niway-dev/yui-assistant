# Thread turn boundaries — design

> **Status: proposed** (2026-09-09). Not implemented. Two decisions are open and
> listed at the end; everything else is a recommendation with its reasoning
> attached, written so the decision can be made from this page alone.
>
> Scope is one pure function and one component: `projectThread`
> (`packages/overlay-core/src/thread-view.ts`) and `SpeechBubble`
> (`apps/desktop/src/renderer/src/features/thread/speech-bubble.tsx`). No event
> is written differently, no file format changes, nothing in the transcription
> pipeline moves.

## Why this exists

Running the redesign branch with a real session, one person spoke without
stopping for two to three minutes. The Thread tab showed it as **one bubble**:
a wall of text under a single `ME` label, growing as they spoke, with no time
on it at all. The observation, and the question, as raised:

> When one person talks non-stop the message box just keeps getting bigger.
> Should we split messages into long chunks of speech — or why not? If the
> bubble says "4:17" and then a mountain of text, it sounds like they said all
> of that in one minute. I'm not saying split everything by the minute, but
> every so often we could open a new bubble, no?

The short answer is yes. The rest of this document is why, where, and by what
rule — and one thing the chat answer got wrong.

## What is actually happening

The transcription pipeline already produces fine-grained events. The voice
activity detector (`packages/overlay-core/src/vad.ts`, `DEFAULT_VAD_CONFIG`)
closes a segment after **560 ms of silence** (28 frames × 20 ms) or at
**12 s** of continuous speech, whichever comes first. Each segment becomes at
most one durable `speech` event with its own `t` (audio onset, 250 ms of
pre-roll included) and its own `durationMs`
(`speech-from-transcription.ts`). A three-minute monologue is therefore
**fifteen to forty events in the log, each correctly timed.**

The thread does not show events; it shows _rows_, and `projectThread` builds
rows by merging adjacent same-speaker, same-echo-status fragments whenever the
gap between one fragment's end and the next fragment's start is at most
**8 s** (`DEFAULT_SPEECH_MERGE_WINDOW_MS`). That rule exists for a good reason
— the VAD emits one segment per pause, so a single spoken sentence often
arrives in two or three pieces — and it was carried in from the
reimplementation reference as documented product behaviour.

What it lacks is a ceiling. A fluent speaker never pauses for 8 s, so every
fragment merges into the previous one, indefinitely. The row keeps a
`startedAt` and an `endedAt`, so it _knows_ it spans three minutes; the bubble
simply renders neither.

So: the log is fine, the projection has no upper bound, and the bubble shows
no time. Three separate facts, and the fix touches only the last two.

## Why it matters

The aesthetic cost — a paragraph that will not stop growing — is the least of
three.

1. **The timestamp lies, or is missing.** Today the bubble shows no time. If
   it showed the row's `startedAt`, a three-minute turn would read as one
   instant. Either way the thread cannot answer "what did they say around
   04:19?", which is a question the product exists to answer.
2. **Provenance.** The screen spec (§8.1) says every answer names the note, the
   capture _and the minute_ it came from, and that an answer with no sources is
   a bug. A citation into a row spanning three minutes — "said at 04:17" — is
   not a minute. Bounding the rows is what makes that citation honest.
3. **Reading.** At speech rate (~150 words per minute) a three-minute turn is
   ~450 words. At the panel's 13px body size and ~90 characters per line that
   is thirty lines with no anchor for the eye — in a window whose whole job is
   to be glanced at during a call.

### What is _not_ affected — a correction

The chat answer claimed the exported `transcript.md` inherits the same problem.
It does not. `renderTranscriptMarkdown` (`transcript-md.ts`) iterates the raw
event array, one line per `speech` event, each with its own ISO timestamp — the
`grep` that suggested otherwise matched a doc comment. The export already has
the granularity this document is about to give the thread.

Likewise the Ask payload and the digest read raw events, not rows
(`digest.ts` keeps its own speech-only transcript). Nothing the assistant reads
changes. This is a display-layer decision from end to end.

## Where the fix belongs

**In the projection.** `projectThread` is a pure function from events to rows,
recomputed fresh on every change; persistence never reads rows back. Changing
the rule migrates nothing and can be changed again tomorrow. It also lands in
both places at once: the live Thread tab and History's stored-session view go
through the identical function, and `thread-view.equivalence.test.tsx` — the
Phase 7 exit criterion — proves they render byte-identically. That test is
unchanged by this work; it is the guarantee that this work applies uniformly.

A property worth naming, because the live view depends on it: **the projection
is prefix-stable.** Whether a fragment opens a new row depends only on the row
it would join — its span and its text — and both are fully determined by
earlier events. Projecting `events[0..n+1]` therefore yields the same rows as
`events[0..n]` except that the last row may have grown or a new last row may
have appeared. Earlier bubbles never reshuffle as speech arrives, and a row's
key (`speech-${startedAt}`, `row-key.ts`) is fixed from the moment it is
created. The rule proposed below preserves this property; any rule that looks
_ahead_ — "split here if the next fragment is long" — would break it.

### Alternatives considered

- **Split in the transcription service.** Emit a "turn boundary" from the
  pipeline. Rejected: the pipeline would be encoding a presentation decision
  into the durable log, and changing the rule later would mean migrating
  files. The log already has the granularity; the view should use it.
- **Lower the merge window.** From 8 s to, say, 2 s, so natural breaths split
  turns. Rejected: a fluent speaker's inter-sentence pauses are under a second,
  so it would not bound a monologue at all — and it would undo the reason the
  window exists (one sentence, three fragments).
- **A fixed interval.** New bubble every N seconds. Rejected, and this is the
  one the question itself pushed back on: it cuts mid-sentence, which leaves a
  worse transcript than the problem it solves.
- **Paragraph markers inside one bubble.** Keep one row per turn, render a time
  marker every so often within it. Rejected for now: it needs the row to carry
  its fragment boundaries (a second data shape), the bubble to render a
  compound body, and it fights the screen spec's own language, which is bubbles
  per turn (`THEM · 09:31`, `ME · 09:32`). It also does nothing for provenance,
  which is row-based.
- **A character or word budget.** Split when the text exceeds N characters at a
  sentence end. Deferred, not rejected: time is the axis the timestamp lies on,
  and at ordinary speech rates a time budget bounds length too. If a very fast
  speaker makes 60 s bubbles too tall, this is the refinement to add — it
  composes with the rule below without changing it.

## The rule

Merge exactly as today, with one more condition. Before folding a fragment `F`
into the current row `R` (same speaker, same echo status, gap ≤ 8 s):

```
span = F.endedAt − R.startedAt

if span > HARD:                              → open a new row with F
if span > SOFT and endsSentence(R.text):     → open a new row with F
otherwise                                    → merge F into R
```

`endsSentence(text)` is true when the trimmed text ends in `.`, `?`, `!` or
`…`, optionally followed by a closing quote or bracket. Whisper punctuates its
output, in both of this app's languages, so in practice the soft rule fires at
the first sentence end after the budget is crossed.

Two consequences of checking _before_ merging rather than after:

- A row closed by the soft rule **always ends at a sentence end** — the
  decision looks at `R.text` as it stands, and `R` is what gets closed. The
  fragment that crossed the budget starts the next row rather than dangling at
  the end of this one.
- A row closed by the hard cap may end mid-sentence. That is the point of the
  cap: it is the answer for a speaker who never closes a sentence, or a Whisper
  output that lost its punctuation. The cut is arbitrary; the time on the
  bubble is still honest.

The rule is deterministic and prefix-stable, so keys stay stable and the
memoised bubbles (`speech-bubble.tsx`'s value comparator) keep skipping
re-renders for rows that did not change. `thread-view.performance.test.tsx`
uses a 50 s sequence and is not reached by either budget.

Both thresholds are exported constants with option overrides, in the same shape
as the two windows that already exist:

```ts
export const DEFAULT_SPEECH_SOFT_SPAN_MS = 60_000;
export const DEFAULT_SPEECH_HARD_SPAN_MS = 120_000;

export interface ThreadProjectionOptions {
  speechMergeWindowMs?: number;
  screenshotAttachWindowMs?: number;
  speechSoftSpanMs?: number;
  speechHardSpanMs?: number;
}
```

`SpeechThreadRow` gains one optional field:

```ts
/**
 * Set on a row the projection opened by splitting the previous same-speaker
 * row on span, not because the speaker changed or the merge window lapsed.
 * The same turn, continued — so the bubble can show the time and drop the
 * label.
 */
continuesPrevious?: true;
```

This is projection data rather than something the bubble infers from its
neighbour: one source of truth, testable on the pure function, and it keeps the
bubble a function of its own row — which is what its memo comparator assumes.

## What the bubble shows

Today: the speaker label, the text, and the echo notice. No time.

Proposed, matching the screen spec's mock (`THEM · 09:31`):

| Row                     | Header                        |
| ----------------------- | ----------------------------- |
| First row of a turn     | `THEM · 09:31` / `ME · 09:32` |
| `continuesPrevious` row | `09:32` alone                 |

The time is the row's `startedAt`, formatted the way the "session started"
divider already is (`thread-tab.tsx`'s `formatStartTime`): the app's locale for
the 12/24-hour form, the **machine's own zone** rather than the app's UTC
`TIME_ZONE`, because a person reading it during the call compares it to the
clock on their own screen. That helper moves out of `thread-tab.tsx` into a
shared one so the divider and the bubbles cannot drift.

The 4px speaker bar stays on continuation rows: the bar says _who_, the missing
label says _still them_. Rendered as `<time dateTime=…>` so the value is
machine-readable and accessible.

No new copy is needed for the time. The two speaker labels already exist
(`thread.speakerMe`, `thread.speakerThem`).

## Numbers

The design doc gives none, so these are a recommendation and a table of what
they mean in practice.

| Threshold | Value | At ~150 wpm            | Why this and not another                                                                                                                                                                                                                              |
| --------- | ----- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Soft      | 60 s  | ~150 words, 8–10 lines | A one-minute answer is normal in an interview and splitting _inside_ it feels arbitrary — so the sentence end, not the clock, makes the cut; 60 s only enables it. The timestamp is never off by more than a minute, which is the unit §8.1 cites in. |
| Hard      | 120 s | ~300 words, ~18 lines  | The safety net for unpunctuated output. The chat answer said 180 s; at 180 s the fallback bubble is ~450 words, which is the wall this document exists to prevent. 2× soft bounds the lie and the wall without firing on any punctuated speech.       |

Both are knobs. If they are wrong, the cost of being wrong is one constant.

## Effects on the rest of the app

| Area                               | Effect                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| Live Thread tab                    | The last bubble grows as today; at a boundary a new bubble appears beneath it. No reshuffle. |
| History detail view                | Same rows, same rule — through the same function.                                            |
| Row keys / memoisation             | Unchanged: keys are `startedAt`, fixed at row creation.                                      |
| `thread-view.equivalence.test.tsx` | Unchanged; still proves live = stored.                                                       |
| `thread-view.performance.test.tsx` | Unchanged; its 50 s sequence never crosses a budget.                                         |
| `transcript.md` export             | **Unaffected** — reads raw events (see the correction above).                                |
| Ask payload, digest                | **Unaffected** — read raw events.                                                            |
| `⌥↓↑` answer paging                | Unaffected — it walks `ask` rows only.                                                       |
| Bundle / performance               | One trailing-character check per merge. The projection stays O(n).                           |

## Testing

All on the pure function, in `thread-view.test.ts`, alongside the existing
merge cases:

- A monologue of 12 s fragments with a full stop every third fragment splits at
  the first sentence end after 60 s, and the closed row ends with that full
  stop.
- The same monologue with no punctuation at all splits at 120 s.
- Punctuation followed by a closing quote still counts as a sentence end.
- A sequence that never crosses 60 s produces exactly the rows it does today.
- The continuation row carries `continuesPrevious: true`; a row opened by a
  speaker change or a lapsed merge window does not.
- Prefix stability: projecting each prefix of a long sequence yields the same
  leading rows as projecting the whole.
- Option overrides for both thresholds behave like the existing two.

On the component, in `speech-bubble.test.tsx`: the first row shows label and
time, a `continuesPrevious` row shows the time alone, and the `<time>` element
carries the ISO value.

## Non-goals

- No change to the event log, the VAD, the echo filter, the digest or the
  export. This is the view.
- No markers inside a bubble, and no character budget — both are recorded
  above as the refinements to reach for if this rule proves insufficient.
- No end-time or duration on the bubble. With rows bounded to ~a minute, the
  next bubble's time says when this one ended.

## Open decisions

1. **The two numbers.** 60 s soft / 120 s hard is the recommendation, for the
   reasons in the table. The chat proposed 180 s for the hard cap; this
   document moves it to 120 s because 180 s reintroduces the wall the soft rule
   exists to prevent.
2. **The continuation header.** Time-only (`09:32`) is the recommendation:
   repeating `ME` every minute is noise, and the bar already says who. The
   alternative — `ME · 09:32` on every row — is simpler and costs nothing to
   switch to later, since the projection carries the flag either way.
3. **Show a time on every bubble now**, independently of splitting? Yes: it is
   the smaller half of the change, it is what the mock shows, and it fixes the
   "when" problem on its own even before any row is split.

## What would reopen this

- Whisper output arriving without terminal punctuation in practice — the hard
  cap would then be doing all the work, and a character budget becomes the
  better soft rule.
- The screen spec later specifying fragment-level display (per-segment times
  inside a turn), which would favour the in-bubble marker alternative.
- Provenance chips on answers ("said at 09:41") landing and needing a finer
  unit than the row — at which point the citation should point at the event,
  not the row, and this rule stops mattering to it.

# Thread turn boundaries — design

> **Status: accepted** (proposed 2026-09-09, decisions taken 2026-09-09). Not
> yet implemented. The decisions: a **60 s soft / 120 s hard** span budget,
> **`ME`/`THEM` and a time on every bubble** including continuations, and the
> time on a bubble means **the start of that block** — precise citations keep
> pointing at the original events.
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

1. **The time is missing, and once shown it would mislead.** Today the bubble
   shows no time. If it showed the row's `startedAt`, a three-minute turn would
   read as one instant. Either way the thread cannot help with "what did they
   say around 04:19?", which is a question the product exists to answer.
2. **Orientation.** The screen spec (§8.1) says every answer names the note,
   the capture _and the minute_ it came from. A thread whose bubbles are
   bounded to about a minute lets a reader find that minute by scrolling.
   This is a reading aid, not the citation mechanism itself — see "What the
   time means" below.
3. **Reading.** At speech rate (~150 words per minute) a three-minute turn is
   ~450 words. At the panel's 13px body size and ~90 characters per line that
   is thirty lines with no anchor for the eye — in a window whose whole job is
   to be glanced at during a call.

### What the time means

The time on a bubble is **when that block started**, not the moment of
everything inside it. A block bounded to roughly a minute makes that a useful
approximation for reading and orientation; it is still an approximation.
Anything that needs the precise moment a sentence was spoken — a provenance
chip on an answer, a "said at" citation — must point at the **original
`speech` event**, which carries its own `t` and `durationMs`, and never at the
row. Rows are a view; events are the record.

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
  per turn (`THEM · 09:31`, `ME · 09:32`).
- **A character or word budget.** Split when the text exceeds N characters at a
  sentence end. Deferred, not rejected: time is the axis the timestamp lies on,
  and at ordinary speech rates a time budget bounds length too. If a very fast
  speaker makes 60 s bubbles too tall, this is the refinement to add — it
  composes with the rule below without changing it.

## The rule

Merge exactly as today, with one more condition. Before folding a fragment `F`
into the current row `R` (same speaker, same echo status, gap ≤ 8 s):

```
span = F.endedAt − R.startedAt          // what R would span if F joined it

if span > HARD:                              → close R; F opens a new row
if span > SOFT and endsSentence(R.text):     → close R; F opens a new row
otherwise                                    → merge F into R
```

`endsSentence(text)` is true when the trimmed text ends in `.`, `?`, `!` or
`…`, optionally followed by a closing quote or bracket.

Read the soft rule literally, because it decides where the cuts land: the
check runs **before adding the fragment that would take the row past 60 s**,
and it looks at the text **as it stands without that fragment**. So:

- If the text already ends a sentence at that point, the row closes **without**
  the fragment — at a span of **at most** 60 s, and typically a little under
  it. A bubble closing at 48 s or 57 s is the rule working, not a bug.
- If the text does not end a sentence, the fragment merges and the row crosses
  60 s. The same check then runs on every later fragment, and the row closes at
  the first one where the text ends a sentence — **after** 60 s, at a sentence
  end.
- If no sentence end arrives, the hard cap closes the row at the first fragment
  that would take it past 120 s, mid-sentence if need be. That is the cap's
  job: the answer for a speaker who never closes a sentence, or a Whisper
  output that lost its punctuation. The cut is arbitrary; the time on the
  bubble is still honest.

A worked example, with 12 s fragments starting at 0 s and a full stop at the
end of every third one — the fragments ending at 36 s, 72 s, 108 s, and so on:

| Fragment | Would span | `R.text` ends a sentence?           | Result                                  |
| -------- | ---------- | ----------------------------------- | --------------------------------------- |
| 0–12     | —          | —                                   | opens row A                             |
| 12–24    | 24 s       | —                                   | merges                                  |
| 24–36    | 36 s       | —                                   | merges (A now ends with `.`)            |
| 36–48    | 48 s       | —                                   | merges                                  |
| 48–60    | 60 s       | —                                   | merges: 60 is not _more than_ 60        |
| 60–72    | 72 s       | no (`x x` since the `.`)            | merges; A is now over budget            |
| 72–84    | 84 s       | yes (fragment 60–72 ended with `.`) | **A closes at 72 s**; opens row B at 72 |

Move the full stops so that fragment 48–60 ends one, and A instead closes at
60 s, before fragment 60–72 is added. Remove them all, and A closes when
fragment 120–132 would take it past 120 s. The tests below are these three
cases.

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

`SpeechThreadRow` does not change. An earlier draft added a `continuesPrevious`
flag so continuation bubbles could drop their label; with the label on every
bubble (below) the flag has no reader, so it is not added.

## Stability — what is promised, and what is not

**Under chronological appends, the projection is prefix-stable.** Whether a
fragment opens a new row depends only on the row it would join — its span and
its text — and both are fully determined by earlier events. Projecting
`events[0..n+1]` therefore yields the same rows as `events[0..n]` except that
the last row may have grown or a new last row may have appeared. Row keys
(`speech-${startedAt}`, `row-key.ts`) are fixed from the moment a row is
created, and the memoised bubbles (`speech-bubble.tsx`'s value comparator) keep
skipping re-renders for rows that did not change. The rule preserves this
property; any rule that looked _ahead_ — "split here if the next fragment is
long" — would break it.

**That promise does not extend to a fragment that arrives late.** `t` is the
audio onset, not the moment the event was appended, and the two channels are
transcribed independently: a `them` segment that started at 10 s can land in
the log after a `me` segment that started at 12 s. `projectThread` sorts by
`t` before projecting — deliberately, so the thread shows the true order — and
that re-sort can change rows from the late fragment's position onward:

- A late fragment that **precedes** the row it merges into moves that row's
  `startedAt`, which is its key. React remounts that bubble.
- A late fragment from the **other speaker** that lands inside a merged row
  splits it: the merge only joins adjacent same-speaker fragments, so the part
  after the insert becomes a new row with a new key.
- With this rule, a late fragment that lands inside a row also **moves where
  the span budget is crossed**, so a boundary can shift by one fragment.

The first two already happen today; this rule adds the third, of the same kind.
None of them makes the thread wrong — each produces the rows the sorted events
warrant — but they do mean "earlier bubbles never change" is only true while
events arrive in order. How often a fragment arrives late depends on the
transcription latency of each channel, which this document does not measure.

## What the bubble shows

Today: the speaker label, the text, and the echo notice. No time.

Now: **`ME · 09:32` / `THEM · 09:31` on every bubble**, matching the screen
spec's mock, continuation bubbles included. The label stays on every block so
that, scrolling a long thread, each block identifies its speaker on its own —
without depending on the colour of the 4px bar, which is not something every
reader can rely on. The time is the block's start, as defined above.

The time is the row's `startedAt`, formatted the way the "session started"
divider already is (`thread-tab.tsx`'s `formatStartTime`): the app's locale for
the 12/24-hour form, the **machine's own zone** rather than the app's UTC
`TIME_ZONE`, because a person reading it during the call compares it to the
clock on their own screen. That helper moves out of `thread-tab.tsx` into a
shared one so the divider and the bubbles cannot drift. Rendered as
`<time dateTime=…>` so the value is machine-readable and accessible.

No new copy is needed. The two speaker labels already exist
(`thread.speakerMe`, `thread.speakerThem`); the separator is punctuation.

## Numbers

The design doc gives none, so these were a recommendation; they are now the
decision.

| Threshold | Value | At ~150 wpm            | Why this and not another                                                                                                                                                                                                                              |
| --------- | ----- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Soft      | 60 s  | ~150 words, 8–10 lines | A one-minute answer is normal in an interview and splitting _inside_ it feels arbitrary — so the sentence end, not the clock, makes the cut; 60 s only enables it. The timestamp is never off by more than a minute, which is the unit §8.1 cites in. |
| Hard      | 120 s | ~300 words, ~18 lines  | The safety net for unpunctuated output. The chat answer said 180 s; at 180 s the fallback bubble is ~450 words, which is the wall this document exists to prevent. 2× soft bounds the lie and the wall without firing on any punctuated speech.       |

Both are knobs. If they are wrong, the cost of being wrong is one constant.

## Effects on the rest of the app

| Area                               | Effect                                                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Live Thread tab                    | The last bubble grows as today; at a boundary a new bubble appears beneath it. No reshuffle while events arrive in order (see Stability). |
| History detail view                | Same rows, same rule — through the same function.                                                                                         |
| Row keys / memoisation             | Unchanged: keys are `startedAt`, fixed at row creation.                                                                                   |
| `thread-view.equivalence.test.tsx` | Unchanged; still proves live = stored.                                                                                                    |
| `thread-view.performance.test.tsx` | Unchanged; its 50 s sequence never crosses a budget.                                                                                      |
| `transcript.md` export             | **Unaffected** — reads raw events (see the correction above).                                                                             |
| Ask payload, digest                | **Unaffected** — read raw events.                                                                                                         |
| `⌥↓↑` answer paging                | Unaffected — it walks `ask` rows only.                                                                                                    |
| Bundle / performance               | One trailing-character check per merge. The projection stays O(n).                                                                        |

## Testing

All on the pure function, in `thread-view.test.ts`, alongside the existing
merge cases, using 12 s fragments so the arithmetic in the worked example is
the arithmetic in the test:

- **Closes at or before 60 s.** The text ends a sentence at the fragment that
  would cross 60 s: the row closes without it — at exactly 60 s of span in
  this fixture, and under 60 s whenever the fragments do not tile the budget —
  ending with that sentence.
- **Closes after 60 s.** The text does not end a sentence at the crossing: the
  row takes that fragment, crosses 60 s, and closes at the next fragment
  boundary where the text ends a sentence.
- **Hard cap.** No punctuation at all: the row closes at the first fragment
  that would take it past 120 s.
- Punctuation followed by a closing quote or bracket still counts as a
  sentence end.
- A sequence that never crosses 60 s produces exactly the rows it does today.
- **Prefix stability under chronological appends:** projecting each prefix of
  a long sequence yields the same leading rows as projecting the whole.
- **A late fragment is re-sorted into place:** a `them` fragment appended last
  but timed inside a merged `me` row splits that row, and the result equals
  projecting the same events in chronological order.
- Option overrides for both thresholds behave like the existing two.

On the component, in `speech-bubble.test.tsx`: every bubble shows its speaker
label and its time, and the `<time>` element carries the ISO value of
`startedAt`.

## Non-goals

- No change to the event log, the VAD, the echo filter, the digest or the
  export. This is the view.
- No markers inside a bubble, and no character budget — both are recorded
  above as the refinements to reach for if this rule proves insufficient.
- No end-time or duration on the bubble. With rows bounded to ~a minute, the
  next bubble's time says when this one ended.
- No attempt to make bubbles immune to late fragments. The thread shows the
  sorted record; a correction that arrives late is shown late.

## Decisions taken

1. **60 s soft / 120 s hard.** The chat proposed 180 s for the hard cap; it was
   moved to 120 s because 180 s reintroduces the wall the soft rule exists to
   prevent.
2. **`ME`/`THEM · time` on every bubble**, continuations included, so each
   block identifies its speaker without relying on colour alone.
3. **A time on every bubble now**, independently of splitting. It is the
   smaller half of the change and fixes the "when" problem on its own.
4. **The time is the block's start.** Precise citations point at events, not
   rows.

## What would reopen this

- Whisper output arriving without terminal punctuation in practice — the hard
  cap would then be doing all the work, and a character budget becomes the
  better soft rule.
- The screen spec later specifying fragment-level display (per-segment times
  inside a turn), which would favour the in-bubble marker alternative.
- Late fragments turning out to be common rather than rare, which would argue
  for the transcription service preserving arrival order per channel or for a
  settling delay before projection — a pipeline question, outside this
  document.

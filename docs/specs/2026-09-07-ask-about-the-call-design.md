# Ask about the call — design

> **Status (checked 2026-10-16):** Implemented and still consistent with the code (`askAboutTheCall` shortcut, `AskRequest.question: null`).
> Current description: `apps/documentation/src/content/docs/desktop/flow/live-session.mdx`, `apps/documentation/src/content/docs/desktop/flow/panel.mdx` and `apps/documentation/src/content/docs/desktop/flow/settings.mdx`.

> **Status: implemented** (proposed 2026-09-07, implemented 2026-09-08, in the pull request that
> carries this line). The capability deferred from the detached-panel plan, plus the Answers tab
> its results land in. The Checklist tab keeps its placeholder, as this document says it should.
>
> Two things this document did not think about, both found in review and both fixed inside the same
> block rather than left for later: the ask took its profile from the panel's mount-once profiles
> list rather than from the running session, so it could answer using **another profile's**
> material — the failure that matters most for a feature whose sentence is "using my material" —
> and the durable `ask` event stored the substituted instruction, so the thread's bubble rendered a
> prompt the person never wrote. "Where the answer goes" below says the event is written "exactly
> as a typed one is"; that is now true of what was _asked_ as well, which is `null` on this path.
> See the [archived "Phase 11 — Ask about the call" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--ask-about-the-call), for what was built, every gate with its
> numbers, and what is still unverified — above all that no test asserts what a model replies, and
> that nobody has watched one answer.

## Why this exists

Ask requires typing. `use-ask.ts` refuses an empty question, and there is no keyboard binding
for it at all — the only way to ask anything is to click into the composer and write.

That is not how this app gets used. Someone asks you a question in a call; you need the
answer now, from your own material, without taking your hands off the conversation. Typing
out what they just asked, in order to be told the answer, is a strange thing to make a person
do.

So: a shortcut that answers the question you were just asked.

## What it actually is

Almost nothing new. `ask-session.ts` already assembles the entire payload — the profile's
instructions, the notes, the history, the checklist, the transcript up to the ask's cutoff,
and any screenshot. The composer contributes exactly one field: `question`.

This supplies that field itself.

**The instruction, fixed and app-supplied:**

> Answer the most recent question directed at me in this conversation, using my material. If
> nobody has asked me anything, say so in one line rather than inventing a question.

It is English because it is a prompt, not product copy — the model reads the conversation's
own language from the transcript and answers in it. It is not a translated string and must
not be added to the message catalogs.

The second sentence is the load-bearing half. Without it the model invents a plausible
question and answers that, which is worse than an honest "nobody asked you anything" because
it looks like a real answer.

## The cutoff is not optional here

A typed Ask can reasonably race the transcription: you knew what you were asking before you
finished typing. An Ask _about what was just said_ cannot — its entire subject is speech that
may still be in the queue.

So this path uses the same brokered cutoff the composer's Ask uses, and honours the same
barrier: it waits for the audio captured up to the moment the shortcut fired, and it surfaces
the same "recent speech is still processing" choice when the wait runs long. Skipping the
barrier here would answer a question the app has not finished hearing.

## Where the answer goes

Nowhere new. It is an `ask` event on the session, exactly as a typed one is, so it appears in
the Thread inline with the conversation and is counted by the Answers badge that already
exists.

What is new is that the **Answers tab** stops saying "coming in the next update". It lists
this session's asks — what was asked and what came back, in the order they happened. A
no-text ask shows as what it was: an ask about the call, rather than a fabricated question
string.

That tab is where a person looks when the thread has scrolled past the answer they wanted,
which is the whole reason it exists separately from Thread.

## Focus, which is already decided

The rule written for the two-window split covers this exactly: **a global shortcut never
moves focus.** The panel appears if it was hidden, the answer streams into it, and the call
keeps the keyboard. Nothing about this feature is worth taking focus for — you did not ask to
type, you asked to be told.

If the panel is hidden when the answer arrives, it is shown without focus, because an answer
nobody can see is not an answer.

## The shortcut

One new rebindable action, `askAboutTheCall`, alongside the others. Default `⌘⇧A` on macOS
and `Ctrl+Shift+A` elsewhere — free in the current set, which the collision guard enforces
rather than trusting.

It does nothing when no session is running. There is no conversation to ask about.

## What this does not do

- **No widget button.** The widget just lost its Ask for good reasons — it promised an answer
  without a question, which the app could not do. It can now, but the widget is a status
  light and a set of controls for the call, not a place to put a second Ask. The composer's
  Ask and this shortcut are the two ways to ask, and each is honest about what it is.
- **No new provider call shape, no new context.** Same payload, same barrier, same streaming.
- **The Checklist tab stays empty.** It is the obvious next slice and it is not this one.
- **No guided setup, no reasoning-model control** — Plans 3 and 4, unchanged.

## Testing

- The instruction is sent verbatim when no question was typed, and a typed question is passed
  through untouched. The point is that one path did not quietly become the other.
- The barrier runs for a no-text ask exactly as for a typed one, including the pending-speech
  decision — a test that skips the barrier for this path would hide the defect this section
  exists to prevent.
- The shortcut is a no-op with no session, and its default collides with nothing (the
  existing guard already covers the second half).
- The Answers tab lists the session's asks in order, shows a no-text ask as an ask about the
  call rather than as an invented question, and is empty — not "coming soon" — when there are
  none.
- No test asserts what the model replies. What is testable is what was sent and what was
  waited for.

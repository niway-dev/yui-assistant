# ADR 0088 — A solo session is a session kind: the person alone, microphone only, Assist answers their own words

- **Status:** proposed (design PR, 2026-10-29). Nothing is built: no `kind` field, no "Start
  solo", no solo instruction exists on `main`.
- **Date:** 2026-10-29
- **Spec:** [Solo sessions and the Script tab](../specs/2026-10-29-solo-sessions-and-script-tab-design.md).
- **Relates to:** [ADR 0048](0048-profiles-are-reusable-help-threads-own-continuity.md) (a profile
  is reusable help), [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) (a mode as a
  launch property, with its start confirmation), [ADR 0049](0049-three-global-shortcuts.md) (no new
  shortcut), [ADR 0083](0083-a-call-continues-in-parts-inside-one-session.md) (a continued call
  keeps its settings), the Assist spec
  (`docs/specs/2026-09-11-assist-and-prompt-redesign-design.md`, the instruction layers).
- **Amplifies:** `docs/execution-plan.md` §1, "a memory assistant, not a teleprompter" (see
  Decision 6).

## Context

Every session today is a call between the person ("Me", the microphone) and someone else ("Them",
system audio). The product's one-activation help, Assist, is written for that: its instruction
asks the model to "find the most recent question or request the other person made". The owner
also uses the app alone: reading a script while recording a video, rehearsing, or talking through
a problem until something lands. In those sessions there is no other person. Assist has nothing to
answer, the rail shows a CALL meter for audio that does not exist, and whatever the microphone
hears is the whole conversation.

The repository has the pieces: `audioMode: "microphone"` already captures the microphone alone;
the bounded transcript already sends the person's own `me:` lines with the last three turns marked
as the focus; `SessionSettings` is frozen in `session.json` at start, stored opaque and validated
on read. What is missing is a name for the situation that the launch, the rail, the panel and the
prompt can all read.

ADR-0048 settled that a profile is reusable help, not an occasion. A "solo" profile would force
people to duplicate every profile they want to use alone, and would make the mode a property of
the wrong thing.

## Decision

1. **A session has a kind.** `SessionSettings.kind` is `"call"` or `"solo"`, chosen at launch and
   frozen with the other settings in `session.json`. Absent means `call`, so every stored session
   keeps its meaning and no migration runs.
2. **Solo captures the microphone only.** `session:start` with kind `solo` stores
   `audioMode: "microphone"` whatever the draft carried; the system channel is never requested.
   The rail shows one meter, the mute card drops "The call is still transcribed", and no status or
   health label about call audio can appear, because there is no wanted system channel. The app
   makes no claim about other voices the microphone still hears: they are transcribed as Me.
3. **Solo is a property of the session, never of the profile.** Any profile runs solo. Profiles
   gain no field; nothing is duplicated.
4. **Assist keeps its button and its global shortcut, and changes whom it answers.** In a solo
   session the question slot carries `SOLO_ASSIST_INSTRUCTION` (the person's own last question or
   thought, last three turns as focus, never an invented question) and the stable prefix carries a
   short solo note after the core text. The label reads "Help me". In a call nothing changes, byte
   for byte. Source policy, cutoff, Recap and Explain are untouched.
5. **Home starts it beside Start.** A secondary "Start solo" entry goes through the same
   `requestStart` path: same profile picker, same readiness gate, same "visible in screen share"
   confirmation (ADR-0066). No new global shortcut (ADR-0049).
6. **The charter is amplified, not reversed.** "A memory assistant, not a teleprompter" meant Yui
   does not feed people lines to say. That stands: in a solo session Yui holds the person's own
   text and answers their own questions when asked, and still never speaks unasked (N3). A dated
   note in `docs/execution-plan.md` points here.

## Alternatives rejected

- **A solo profile.** Fewest new concepts. Rejected: it contradicts ADR-0048 and duplicates every
  profile people want to use alone ("Sales" and "Sales, solo").
- **Infer solo from `audioMode: "microphone"`, no field.** No schema change. Rejected: "Mic only"
  also serves calls where the person does not capture the system (a phone on speaker, a room);
  the launch would have to guess whom Assist answers from a capture setting.
- **A new action ("Help me") beside Assist.** Clean separation. Rejected: one more button on a
  full row, two shortcuts to remember, and in a call the person would not know which to press.
- **An adaptive Assist in every session**: when the last turns are all Me, treat the person's
  words as the question. Rejected for now: in a real call, answering what the person said instead
  of what they were asked is the most expensive mistake the product can make, and it cannot be
  proven on the transcripts the repository has today. See the reopen condition.
- **A separate teleprompter window or app surface.** Rejected: the panel is already the reading
  surface, protected like every other window, and ADR-0073 forbids anything the OS would draw
  outside it.
- **Suppress "Them" by diarisation when the microphone hears others.** Rejected: there is no
  diarisation in the product (channel labels are the only speaker attribution), and promising a
  filter the app cannot keep would be a false claim.

## Consequences

- `SessionSettings`, `isSessionSettings`, `recordableSessionSettings` and `readSessionSettings`
  gain the field; `session:start` gains one rule; `CurrentSession` carries the kind to every window.
- `composeInstructions` takes a session kind (default `call`); `runAsk` picks the assist
  instruction by it. The stable prefix stays a pure function of frozen settings (N8).
- Home, the rail, the panel's composer and History read the kind; the flow pages for each change
  in the same PR.
- A continued call (ADR-0083) keeps its stored kind.
- The quick-call profile can run solo; nothing about it changes.

## Non-goals

- Switching kind mid-session; a per-profile default kind; a solo-only shortcut.
- Voice-following scroll, auto-scroll, or any proactive answer.
- Research of a pasted link or text; memory across solo sessions.
- Changing the start gate's screen-permission requirement (spec, open question 2).

## What would reopen this

- Real solo and call transcripts show that an adaptive Assist (answer my own words when the last
  turns are mine) is safe in calls; then the "new action" and "adaptive" alternatives are
  re-evaluated with that evidence.
- The owner wants a profile to always start solo; then a profile default is designed within
  ADR-0048's "launch shortcuts, never ownership" rule.
- A solo session needs material that is not profile notes (a pasted link, a loaded document);
  then the research spec named in the design's §8 decides where it lives.

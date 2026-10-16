# ADR 0043 — Assistant styles are separate from threads; confidentiality stays with the thread

- **Status:** superseded by ADR-0048; replacement implementation pending. See
  `docs/specs/2026-10-16-meeting-threads-design.md` and `docs/plans/2026-10-16-meeting-threads.md`.
- **Date:** 2026-10-16
- **Spec:** `docs/specs/2026-10-16-meeting-threads-design.md`. **Related:** ADR-0042, ADR-0044. **Touches, without changing:** the confidential hard stop (`confidential-policy.ts`, N6/D13) and ADR-0038 (the chosen provider is the only one called).

## Amendment (2026-10-16)

[ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md) replaces minimal styles with reusable profiles containing references and checklist templates. The “data beyond instructions” reopen condition is met. Thread protection remains, while sensitive profile material and individual sessions may add local-only restrictions. Default links are launch shortcuts; each session records its chosen profile independently. Original decision text is preserved below.

## Context

A profile's `profile.md` body is the instructions Yui answers with. The same
instructions are wanted for different conversations ("Developer" for both the
Atlas daily and the Atlas product review), and the owner wants to edit them
in one place. At the same time the brief's hard rule is that a free-text fact
about one client must never enter every conversation that uses the same
style, and that changing a style must not move or erase history.

`confidential: true` and `model:` today live next to the instructions. They
are not instructions: they decide where answers and digests may run for a
conversation.

## Decision

1. **A style is `userData/styles/<slug>/style.md`:** frontmatter `name` and
   optional `model`, body = instructions. It has no checklist, notes, history
   or memory, by construction. One style, `general`, is seeded on first run
   with `PROFILE_INSTRUCTIONS_SEED`.
2. **A thread names exactly one style** (`style:` in `meeting.md`). Editing a
   style changes how Yui answers in every thread that uses it, from the next
   call; it changes nothing in any thread's folder. The Settings screen shows
   "Used by" so the blast radius is visible before saving.
3. **Confidentiality and the local-model override belong to the thread.**
   `confidential` and `model` stay managed keys of `meeting.md`; a style's
   `model` is a preference the thread's `model` overrides. The existing gate
   (`resolveReasoningAccess`) reads the thread, so a confidential thread
   refuses cloud answers and digests whatever style it uses.
4. **Thread context is not a style.** "What Yui should know about this
   meeting" is `meeting.md`'s body, composed after the style's instructions
   (`composeInstructions` gains a `threadContext` block). It never leaks into
   another thread because it is read from the thread folder only.
5. **Deleting a style in use is refused** with the list of threads using it.

## Alternatives rejected

- **Instructions stay on the thread, no style entity.** Simplest; it is what
  profiles do. Rejected: the owner wants one edit to reach every daily and
  review that share a posture, and the wizard wants to suggest a reusable
  template, not copy text into each thread.
- **Styles as templates copied into the thread at creation.** No shared
  edits, no "used by". Rejected for the same reason; it also makes "which
  threads say this" unanswerable.
- **Per-thread overrides of individual style fields.** Flexible, and the
  brief lists it as undecided. Rejected for v1: it needs an editing model
  (which field wins, how it is shown) that nobody has asked for yet; thread
  context already covers "add something for this meeting".
- **Confidentiality on the style.** Fewer places to set it. Rejected: a
  "Sales" style used for a confidential client and a public demo would have
  to be two styles, which recreates the profile problem.

## Consequences

- A new `styles:*` channel group and a Settings section.
- `composeInstructions` takes two blocks instead of one; `core-instructions`
  and `base-instructions` are unchanged.
- The migration (ADR-0044) creates one style per profile whose body is not
  the seed, named after the profile, so nothing anyone wrote is lost.
- A thread with a dangling `style:` (file deleted by hand) falls back to
  `general` at read time and is reported in `meetings:get`, never crashes.

## Non-goals

- Per-thread field overrides, style versioning, sharing styles between
  machines.

## What would reopen this

- The owner asks for "this thread, but shorter answers" often enough that
  copying the style is the workaround; then field-level overrides get the
  editing model this ADR deferred.
- A style needs data beyond instructions (a glossary, a language), at which
  point it becomes a folder like a thread and this ADR's "one file by
  construction" guarantee is restated.

# ADR 0009 — Drop the emergency-erase shortcut for now

- **Status:** accepted; the dropped-erase decision holds. The "six actions" count and the
  toggle-visibility shortcut are stale (see the 2026-10-16 amendments). The set is now three
  actions ([ADR-0049](0049-three-global-shortcuts.md)).
- **Date:** 2026-09-03
- **Applies to:** Phase 3's default shortcut set
- **Blocks:** nothing — this closes a Phase 3 deliverable ("a decision on the
  emergency-erase shortcut: keep, change or drop")

## Context

`09-reimplementation-reference.md` §8 lists `Cmd/Ctrl + Shift + E` as the old
app's "existing high-risk shutdown/wipe flow whose product policy was never
settled," and explicitly asks this repository to "reassess its product
policy before copying" rather than carry it over by default. §11 separately
lists "emergency erase policy" as part of open decision O4 (privacy and
retention), which blocks Phase 10, not Phase 3.

At this point in the build (end of Phase 3), there is close to nothing for
an erase action to erase: no session ever gets recorded (Phase 5's event log
and Phase 9's session-as-folder persistence do not exist yet), no profile
holds anything more than what Phase 6 will introduce, and no transcript or
transport log exists to be a liability in the first place. Building a
"wipe" action now would mean designing a destructive, irreversible operation
against a data model that has not been designed yet.

## Decision

**Drop the emergency-erase shortcut from Phase 3's default set entirely.**
It is not bound, not persisted, and does not appear in the shortcut editor.
`ShortcutAction` (the discriminated set of bindable actions,
`src/shared/types`) does not include it.

This is not a permanent removal — it is a deferral to the point where it
would mean something. Two things need to exist before it can be
meaningfully redesigned:

1. **Real data to erase** (Phase 5's event log, Phase 9's session store) —
   before that, "erase" has no well-defined target.
2. **A settled privacy/retention policy** (O4, Phase 10) — what "erase"
   should actually do (the current session only? every stored session?
   profiles too? credentials in `safeStorage`?) is a product decision this
   repository has not made, and copying the old app's scope for it would be
   exactly the un-reassessed carry-over the spec warns against.

## Alternatives rejected

- **Keep it, bound to a no-op or a "quit the app" fallback.** Rejected: a
  shortcut labelled "emergency erase" that does not erase anything is worse
  than no shortcut at all — it teaches the user a false sense of the
  product's behaviour under the exact circumstances (panic, needing to hide
  something fast) where that mistrust matters most.
- **Keep it bound to something narrower now** (e.g., just `hide()` the
  window, an alias for the toggle-visibility shortcut). Rejected: aliasing a
  high-stakes label onto a low-stakes action is misleading in the other
  direction, and toggle-visibility (`Cmd/Ctrl + \`) already exists as its
  own, honestly-labelled shortcut.
- **Design the real erase flow now, ahead of Phase 9/O4.** Rejected: it
  would mean guessing at retention policy and data scope this repository
  has explicitly deferred to a dedicated decision (O4), and building a
  destructive action against a guess is precisely the kind of un-reasoned
  carry-over N1 (clean-room, behaviour-level specification, not blind
  reproduction) argues against for a feature whose own source app never
  settled its policy either.

## Consequences

- Phase 3's default shortcut table has six actions, not seven: move
  (4 directions, or one action parameterised by direction — implementation's
  call), toggle visibility, toggle click-through. The three session/answer
  actions (`Ask`/capture screen, previous/next answer, scroll thread) are
  also absent from Phase 3 specifically because their features do not exist
  yet (Phases 6–8) — see the phase's own scoping note in
  [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#scope-decided-before-writing-any-code), not this ADR.
- The shortcut editor UI has no "emergency erase" row to render, style, or
  warn about — one less high-stakes UI surface to get right before Phase 9.

## Non-goals

- Deciding what a future erase action does. That is O4's job, informed by
  whatever Phase 9's actual data model turns out to be.
- Removing the _concept_ from the product. Nothing here says this repository
  will never have one — only that Phase 3 is not where it gets designed.

## What would reopen this

- Phase 9 landing session persistence and Phase 10 closing O4 — at that
  point, design an erase action against the real data model and the settled
  retention policy, add it to `ShortcutAction`, and give it its own ADR
  rather than retroactively editing this one.
- A concrete user request for a "panic hide/clear" capability before Phase
  9 — if that happens, scope it explicitly as new, reasoned work (most
  likely just the existing toggle-visibility shortcut, which already
  exists), not a resurrection of the old app's unsettled flow.

## Amendment (2026-10-16): the shortcut set grew; toggle visibility is retired

The "six actions" count describes Phase 3 only. `SHORTCUT_ACTIONS` in
`apps/desktop/src/shared/types/shortcuts.ts` now lists 14: `moveWidgetUp`,
`moveWidgetDown`, `moveWidgetLeft`, `moveWidgetRight`, `toggleClickThrough`,
`captureScreenshot`, `previousAnswer`, `nextAnswer`, `scrollThreadUp`,
`scrollThreadDown`, `togglePanel`, `showBaseApp`, `gatherWindows` and
`askAboutTheCall`. `toggleVisibility` was retired by the detached-panel work (the
widget is the session's status light and can no longer be hidden), and
`moveOverlay*` became `moveWidget*`. Emergency erase is still not bindable, which
is this ADR's actual decision. The "existing toggle-visibility shortcut" it
mentions as the nearest panic option therefore no longer exists.

## Amendment (2026-10-16): the set was cut to three

[ADR-0049](0049-three-global-shortcuts.md) removed eleven of the 14 actions listed above.
`SHORTCUT_ACTIONS` is now `togglePanel`, `askAboutTheCall` and `captureScreenshot`. Emergency erase
is still not bindable, which remains this ADR's decision.

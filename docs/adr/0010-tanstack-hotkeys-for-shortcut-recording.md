# ADR 0010 — TanStack Hotkeys for the shortcut-recording UI only

- **Status:** accepted
- **Date:** 2026-09-03
- **Applies to:** the renderer's shortcut-editor UI (Phase 3)
- **Does not apply to:** the actual global shortcut registration, which stays
  Electron `globalShortcut` in the main process — see "What this is not"

## Context

Phase 3 needs an editor UI where the user can rebind a shortcut by clicking a
field and pressing a new key combination — the spec's own "an editor UI" and
"an existing high-risk shutdown/wipe flow" language aside, this is the same
"click here and press your shortcut" pattern every OS preferences panel and
every IDE shortcut editor uses. The product owner asked for TanStack's
hotkeys library (`https://tanstack.com/hotkeys/latest`) specifically for
this.

Researched directly against the library's own docs (electronjs.org-style
vendor documentation, a permitted input per ADR-0002 rule 2) before writing
any code:

- Packages: `@tanstack/hotkeys` (framework-agnostic core) +
  `@tanstack/react-hotkeys` (React adapter, re-exports the core — installing
  both is unnecessary). Published versions at the time of this ADR:
  `@tanstack/hotkeys@0.8.0`, `@tanstack/react-hotkeys@0.10.0`.
- **The library states its own status as alpha**, verbatim from its docs:
  "TanStack Hotkeys is alpha. We are actively developing the library and are
  open to feedback and contributions." Both packages are pre-1.0.
- It ships a purpose-built API for exactly this UI:
  `useHotkeyRecorder()` (React) / `HotkeyRecorder` (core) — starts a
  `keydown` listener, converts the captured combination to a hotkey value,
  and exposes `isRecording`/`recordedHotkey`/`start`/`stop`/`cancel`.
  `formatForDisplay()` renders a hotkey with the correct platform symbols
  (⌘ vs Ctrl) for showing the current binding.
- **It has no OS-level/global-shortcut capability.** Every mechanism it
  documents is a standard DOM `keydown`/`keyup` listener attached to an
  element, `document`, or `window` (the `target` option). Nothing in its
  docs claims it works while unfocused — the opposite of what Phase 3's
  actual global shortcuts require (`09-reimplementation-reference.md` §8:
  "they work while another app owns focus").
- It has no named-scope system (a `/guides/scopes` page does not exist);
  "scoping" in this library means the `target` DOM node plus the `enabled`
  boolean option, nothing more.

## Decision

**Use `@tanstack/react-hotkeys`'s `useHotkeyRecorder` for the shortcut
editor's "press your new combo" capture, and nowhere else.** The recorded
combo is converted to an Electron accelerator string and sent over IPC to
the main process, which is the only thing that ever calls
`globalShortcut.register` — recording and registration are two different
concerns, handled by two different mechanisms, on two sides of the process
boundary, and this ADR keeps that boundary explicit rather than letting a
renderer library's convenience blur it.

### What this is not

TanStack Hotkeys does **not** replace Electron's `globalShortcut` API for
the product's actual shortcuts (move, toggle visibility, toggle
click-through, and whatever Phase 6–8 add later). Those must keep working
while the app is unfocused — the entire point of a global shortcut — which
a DOM keyboard listener structurally cannot do (a background renderer
receives no `keydown` events for a window that is not focused, let alone
for input directed at a different application entirely). `global-shortcuts.ts`
(the main-process subsystem, adapted from Kaipu's pattern per ADR-0005)
remains the sole path from a key combination to an actual product action.

### The alpha risk, stated plainly

Adopting a pre-1.0, self-described-alpha library for a UI surface is a real
risk: breaking changes between minor versions, a smaller ecosystem to debug
against, potential abandonment. This is accepted because the blast radius is
deliberately small — `useHotkeyRecorder` touches exactly one UI flow
(recording a new binding), it is not on the path of any global shortcut
actually firing, and the conversion from its recorded value to an Electron
accelerator string is one isolated, unit-tested function
(`recorded-hotkey-to-accelerator.ts` or similar). If the library breaks or
is abandoned, replacing it means rewriting that one recorder component
against a plain `keydown` listener — the kind of thing `createHotkeyHandler`
from the same package's core already shows is a small amount of code — not
a rearchitecture.

## Alternatives rejected

- **A plain `keydown` listener written by hand**, with no library. Rejected
  only because the product owner explicitly asked for TanStack's library;
  on technical merits alone this would have been the lower-risk default (no
  alpha dependency), and it remains the documented fallback if the alpha
  risk materializes — see "The alpha risk" above.
- **Use TanStack Hotkeys for the actual global shortcuts too** (skip
  `globalShortcut` entirely). Rejected: the library has no mechanism for
  this at all — every documented API is a DOM event listener, which cannot
  observe key presses while the app is unfocused. This is not a preference,
  it is what the library's own architecture is (and is not) capable of.
- **`react-hotkeys-hook` or `mousetrap`** (more mature, non-alpha
  alternatives with similar recording-adjacent features). Not evaluated in
  depth — the product owner's direction to use TanStack's library is
  followed as given, scoped narrowly enough (one UI flow) that the maturity
  gap matters less than it would for a load-bearing subsystem.

## Consequences

- `apps/desktop/package.json` gains `@tanstack/react-hotkeys` (exact version
  pinned, matching this repository's convention for pre-1.0 dependencies —
  see TanStack AI's own exact-pin treatment, Phase 8).
- One new pure, unit-tested conversion function translates a recorded
  TanStack hotkey value into an Electron accelerator string (and the
  reverse, for displaying the persisted accelerator using
  `formatForDisplay`-equivalent platform symbols) — this is the seam that
  isolates the rest of the app from the library's shape.
- `docs/provenance-ledger.md` gains a row: `@tanstack/react-hotkeys`,
  tanstack.com, MIT, vendor dependency, alpha noted.

## Non-goals

- Adopting TanStack Hotkeys for any shortcut display/formatting outside the
  recorder flow, if a simpler hand-written formatter turns out clearer for
  the rest of the Settings page.
- Vim-style key sequences (the package has `SequenceManager`/
  `createSequenceMatcher` primitives; not needed by anything Phase 3 asks
  for).

## What would reopen this

- TanStack Hotkeys reaching a stable 1.0 — revisit whether its scope should
  grow (e.g., replacing hand-written display formatting) now that the alpha
  caveat no longer applies.
- The library being abandoned or breaking in a way that costs more than the
  one recorder component to fix — fall back to a plain `keydown` listener
  as scoped in "The alpha risk" above, and record that as a superseding ADR
  rather than silently patching around it.

# ADR 0008 — A runtime debug/demo toggle that suspends content protection, with mandatory guardrails

- **Status:** accepted; amended by ADR-0065
- **Amended by:** [ADR-0065](0065-visible-in-screen-share-is-a-product-mode.md) (an official
  "Visible in screen share" mode with an always-on indicator)
- **Date:** 2026-09-03
- **Applies to:** `apps/desktop/src/main/overlay/{capture-visibility,overlay-window}.ts`,
  `src/main/ipc/overlay.ipc.ts`, the renderer's Settings screen and app-shell banner

## Context

Phase 2's product owner verified content protection works exactly as
intended — real screen shares and screen recordings do not show the overlay,
confirmed on real hardware with a real Google Meet call and a phone photo of
the physical laptop screen ([`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#human-verification-2026-09-03)'s Phase 2 entry has the
evidence). Immediately afterward, a real, legitimate friction surfaced: the
overlay's whole value is that it never appears in a capture, but that means
its owner _also_ cannot screenshot or screen-record it themselves — for a
product demo, or to attach to a bug report. Phase 2 already has a mechanism
that suspends protection (`content-protection-gate.ts`'s
`OVERLAY_DISABLE_CONTENT_PROTECTION` + `!isPackaged` gate), but it is
deliberately, structurally impossible to trigger in a packaged build — that
was correct for the acceptance test's negative case (§1's control build must
never ship), but it means it cannot serve this different, legitimate need
either.

## Decision

**A second, independent mechanism**: a runtime toggle, reachable from
Settings, available even in a packaged build, that temporarily suspends
content protection — with guardrails that keep it from becoming a real
privacy hole:

1. **Never persisted.** `CaptureVisibilityState` (`capture-visibility.ts`) is
   in-memory only, never written to `SettingsStore`/`AppSettings` (disk
   JSON). Every launch starts protected (`false`), regardless of what a
   previous session left it as — leaving it on by accident costs at most the
   current session, never a real meeting started later that day with a stale
   preference nobody remembers setting.
2. **An unmissable, in-window visual indicator.** A bright red banner
   (`app.tsx`/`app.module.css`) renders across the top of the app whenever
   the override is active, reading "Visible in screen captures — not
   protected right now." Deliberately painted _inside_ the app's own window,
   not an OS-level notification: it is therefore visible in exactly the
   captures the override exposes the window to, so a demo recording or
   screenshot made with this on shows, unambiguously, that protection was
   off — nobody reviewing that recording later can mistake it for the real,
   protected behaviour.
3. **Independent of the build-time gate.** `resolveContentProtection`
   combines `baseProtectionEnabled` (can this build protect at all —
   `content-protection-gate.ts`) with `debugCaptureVisible` (is it
   deliberately suspended right now). The dev-only control build is
   unaffected either way: `false && anything` is always `false`. This
   toggle only has an effect on a normal build that could otherwise protect.
4. **One IPC-reachable path.** `overlay.ipc.ts` is the only channel that can
   call `OverlayWindow.setCaptureVisible` — nothing else in the renderer
   boundary can reach `setContentProtection` directly.

This is a genuinely different guarantee from N4 ("the overlay must be
capture-excluded, and it must be tested"). N4 describes the _default_,
real-use behaviour a person relies on during an actual meeting; this toggle
is an explicit, user-initiated, visually-loud opt-out for a specific,
declared use case (demos, bug reports), never silent and never persisted
past the session that turned it on.

## Alternatives rejected

- **Reuse the existing dev-only control-build flag for this.** Rejected on
  its own terms: that gate's entire value is "structurally impossible to
  ship enabled in a packaged build" (ADR-0002/Phase 2's control-build
  requirement). Making it reachable from a packaged build's Settings screen
  would delete that guarantee for the acceptance test's negative case too.
- **A keyboard shortcut instead of a Settings toggle.** More natural for "flip
  it, take the shot, flip it back" — but the global-shortcut subsystem does
  not exist yet (Phase 3). Settings is the correct minimal implementation
  now; a shortcut binding can be added once Phase 3 lands, calling the same
  `setCaptureVisible` this ADR introduces.
- **Persist the preference** (so a demo session does not need re-enabling
  after a restart). Rejected: persistence is exactly the failure mode this
  ADR exists to prevent — "I forgot I left it on" is a real privacy
  incident the very first time it happens during an actual meeting, and the
  toggle's use case (a one-off demo or bug report) does not need it to
  survive a restart anyway.
- **No visual indicator, trust the Settings toggle's own state.** Rejected:
  the point of the indicator is that it is visible in the _capture itself_,
  which the Settings screen's checkbox is not (nobody watching a shared demo
  recording can see your Settings screen). Without it, a demo recording
  gives no signal to anyone reviewing it later that this was intentional,
  temporary, and not the product's real behaviour.

## Consequences

- `OverlayWindow`'s public interface grows `setCaptureVisible(visible):
boolean`, returning the protection state actually applied — callers never
  have to re-derive it from two separate pieces of state.
- `contentProtectionEnabled` on `OverlayWindow` becomes a live getter rather
  than a value captured once at construction, since it can now change after
  the window exists.
- The renderer gains a new provider (`CaptureVisibilityProvider`), mirroring
  `SettingsProvider`'s shape exactly: `main.tsx` fetches the live value
  before the first paint (alongside settings), specifically so the banner
  can never wrongly read "protected" for even one frame while the real
  window is, in fact, exposed — the same reasoning `SettingsProvider`
  already applies to avoid a flash of the wrong language.
- `docs/provenance-ledger.md`/Phase 8's tool-approval table is unaffected —
  this is a main-process/Settings-only capability, not a model tool.

## Non-goals

- A shortcut binding for this toggle (Phase 3's job, once the shortcut
  subsystem exists).
- Any change to the Phase 2 acceptance test's control build or its gating —
  that mechanism is untouched, this ADR adds a second, independent one.
- Auto-disabling the toggle after a fixed timeout, or warning before a
  session starts if it is still on. Worth considering once Phase 3
  (sessions don't exist as a concept yet) makes "a live session is
  starting" a real event to hook into.

## What would reopen this

- A real incident (or near-miss) of someone starting a genuine meeting with
  this toggle still on from an earlier demo — would justify the auto-expiry
  or pre-session-warning behaviour named above as a Non-goal here.
- Phase 3 landing the shortcut subsystem: revisit whether a shortcut should
  bind to this, and whether the visual indicator needs a shortcut-specific
  affordance (e.g. shown in the shortcut editor too).

## Amendment (2026-10-20)

[ADR-0065](0065-visible-in-screen-share-is-a-product-mode.md) promotes this toggle to an official
product mode, "Visible in screen share". Facts that changed:

- **Framing.** The toggle is no longer for demos and bug reports only; no user-facing copy calls it
  debug or demo. The Settings row is "Visible in screen share".
- **Guardrail 2, the indicator.** The red banner ("Visible in screen captures — not protected right
  now"), the panel's red strip and the rail's red block are gone. A share indicator is always
  present on every surface, in both states: a calm "Hidden from screen share" and a violet
  "Visible in screen share" with a violet window edge. It is still painted inside the windows, so
  it still appears in exactly the captures the mode exposes.
- **What the renderer is told.** Main now reports a `CaptureVisibilityStatus { visible, canHide }`
  derived from every window's applied protection and from whether the build and platform can
  protect at all (`setContentProtection` is macOS/Windows only), instead of the session window's
  boolean. The channels are `overlay:get-capture-visibility`, `overlay:set-capture-visible` and
  `overlay:capture-visibility-changed`.
- **Guardrail 3's names.** `resolveContentProtection` takes `captureVisibleRequested` instead of
  `debugCaptureVisible`; the rule (`base && !requested`) is unchanged.

Unchanged: guardrail 1 (never persisted, hidden on every launch), guardrail 4 (`overlay.ipc.ts` is
the one IPC-reachable path), and the dev control build's independence.

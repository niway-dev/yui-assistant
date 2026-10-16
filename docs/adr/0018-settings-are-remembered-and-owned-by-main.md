# ADR 0018 — Home's choices are remembered, and main owns them

- **Status:** accepted by the product owner (2026-09-24, "quiero que nuestras
  opciones seleccionadas queden grabadas… porque cada vez cambio a parakeet
  cuando deberia estar guardado"); implemented on
  `feat/remembered-session-defaults`.
- **Date:** 2026-09-24
- **Amended by:** ADR-0025 (no engine choice left to remember), ADR-0030 and ADR-0031 (more reasoning modes)

## Context

Three complaints arrived together, and they turned out to be one cause.

**1. Home reset itself.** The engine choice ADR-0017 shipped was a _per-session
override_: `useSessionDraft` seeded a private `useState` copy from the stored
settings and, by explicit design, never wrote back — the spec's "Per-session
settings versus defaults". Settings kept a second copy of the same control as
the default a new session inherits. In practice nobody found that second
screen. Every session began by re-picking Parakeet, and the stored default
stayed on `local-whisper`, a value its owner had never chosen.

**2. Every post-session summary failed.** 15 of 15 stored sessions carried
`digest.lastError: "No Gemini API key is configured yet"` — including three
whose own `session.json` recorded `reasoningMode: "local-llama"`. The digest
resolves against _stored_ settings (correctly — see ADR-0019 for that half),
and the stored value said Gemini because nothing Home did ever reached it.

**3. The defaults pointed at something unreachable.**
`DEFAULT_REASONING_MODE` was `"gemini"` (D14: "transcribe locally, reason in
the cloud"). A fresh install holds no Gemini API key and has no way to acquire
one on its own, so the shipped default named a provider the app could not
reach. Every unattended job resolving against it failed until somebody noticed.

The owner's proposed fix was a zustand store with `persist` over
`localStorage`. That would have fixed the dropdown and nothing else: the
renderer's `localStorage` is invisible to main, and main is the process that
spawns the transcription engine (`transcription/engines.ts`), builds the
reasoning provider (`ai/reasoning-provider.ts`), and runs the digest from
`bootstrap()` **before any window exists** (`index.ts`'s
`resumePendingDigests()`). A preference kept only in the renderer reproduces,
by design, the bug this app already shipped once: a session that looked like
Parakeet and really ran Whisper
(`docs/handoffs/2026-09-22-transcription-state.md`).

## Decision

**1. A choice made on Home is remembered.** `useSessionDraft` no longer keeps a
private copy; its setters write through to the stored settings. Home and the
Settings section are two views of one value, not an override and a default.

The guarantee the private copy was protecting is unaffected, because it never
lived there: `session:start` copies the settings into the session's own
`session.json` (`session-manager.ts`'s `sessionSettingsFrom`), so a session is
still a snapshot and a setting changed mid-call cannot reach the session
already running. That invariant lives in main, where it holds regardless of
what the renderer does.

`profileSlug` stays per-session — it is not a stored preference at all.

**2. Main stays the single source of truth; the renderer mirrors it.** The
React context is replaced by a zustand store (`app/settings-store.ts`) with
**no `persist` middleware**. Each setter round-trips through `settings:update`;
main sanitises, writes `userData/settings.json`, and returns the result, which
is what the store then holds — never the optimistic patch, so a value main
refused cannot linger on screen looking accepted. The store is seeded by a
plain `hydrateSettings()` call before the first paint and follows main's
`settings:changed` broadcasts.

zustand earns its place as the _mirror_: no provider in the tree (which is what
lets `main.tsx` seed it outside React), selector subscriptions instead of a
13-dependency `useMemo` rebuilt on every settings change.

**3. `DEFAULT_REASONING_MODE` becomes `local-llama`.** A default must name
something a fresh install can reach. `local-llama` can also be missing, but it
fails with an instruction that machine can act on ("Run bun run setup:local")
and it is what this repository's own setup installs. Gemini remains a
first-class choice; it is no longer what someone who has chosen nothing gets.

**4. Options a machine cannot run stop going first.**
`transcriptionOptionsByAvailability` sinks an engine whose runtime is not
installed to the bottom of both lists, and Home's Answers list puts the local
models above Gemini. Nothing is hidden — hiding the gap would hide the fix —
but a list's first entry reads as the recommended one, and it should not name
the one thing that cannot work.

## Alternatives rejected

- **zustand + `persist` over `localStorage`**, as first proposed. Fixes the
  dropdown, leaves main reading `settings.json`. Two sources of truth, one of
  them invisible to the process that acts on the value, and the app's own
  worst shipped bug rebuilt deliberately.
- **A custom zustand `StateStorage` backed by IPC.** Technically possible, but
  `persist` assumes the client owns the state: it round-trips the whole object
  instead of a patch, and has no concept of an owner that validates and may
  hand back something else. The setter already _is_ the write.
- **Keep the override and add a separate "remember my last choice" field.**
  A third stored value describing the relationship between the other two,
  to serve a distinction nobody had asked for.
- **Leave the defaults and teach people to use the Settings screen.** The
  evidence was a month of sessions saying they did not.

## Consequences

- The Settings transcription/answer sections now mirror Home rather than
  standing apart from it. Their "New sessions start with…" wording stays true.
- A one-off session with a different engine now changes the default. That is
  the trade the owner asked for, and the cost is one extra change back.
- Existing `settings.json` files keep `reasoningMode: "gemini"` — the new
  default only applies where nothing was stored. Anyone already on Gemini with
  no key must pick a local model once (Home now lists them first).
- The renderer has no `SettingsProvider`; a component that reads `useSettings()`
  without a hydrated store throws, deliberately, rather than rendering
  plausible-looking defaults that are not the person's.

## Non-goals

- Per-session overrides in general. This ADR does not say a session can never
  diverge from the defaults — only that Home's controls are not that mechanism.
- Persisting anything else in the renderer. Ephemeral per-window UI state
  (scroll positions, open panels) is untouched and may use browser storage.
- Migrating existing stored settings.

## What would reopen this

- A second surface that genuinely needs a different engine from the stored one
  at the same time (two concurrent sessions, a batch re-transcription tool).
  Then a per-session override comes back — as an explicit, named concept with
  its own control, not as a screen that silently forgets.
- Settings growing large or high-frequency enough that a JSON file per write
  hurts; the owner changes, the split does not.

## Reusable version

The product-agnostic rule — who owns persisted state once a client app has
more than one runtime, and when `persist` middleware is right — is in the
knowledge hub, not duplicated here:
[`general-knowledge/architecture/client-state-persistence.md`](https://github.com/csdev19/general-knowledge/blob/main/architecture/client-state-persistence.md).

## Amendment (2026-10-16): the settings surface has grown

Main still owns the settings (`apps/desktop/src/main/infrastructure/settings-store.ts`).
What changed: `REASONING_MODES` (`packages/overlay-core/src/reasoning-selection.ts`)
is now `gemini | openai | anthropic | local-llama` (ADR-0030, ADR-0031), while
`DEFAULT_REASONING_MODE` is still `local-llama`. The transcription-engine choice
this ADR made sticky is gone with Whisper (ADR-0025). Settings also carry
`recapReasoningMode` and `setupVersion` (`apps/desktop/src/shared/types/settings.ts`);
`setupVersion` records the last guided-setup version the user completed.

# 10 — Execution plan for the new repository

**Written:** 2026-09-03
**Role:** this is the **coordinator**. `09-reimplementation-reference.md` says _what must be true_; this document says _in what order it gets built, who checks it, and when a phase is done_.
**Audience:** whoever — person or agent — opens the new repository on day one.

> Copy this file into the new repository as its first planning document. Once there, it is the living plan: phases get checked off, dates get filled in, and decisions that were open here get closed there as ADRs. This copy stays frozen as the hand-over record.

**This is that copy**, landed in `invisible-assistant` on 2026-09-03. The source
document (`cheating-daddy-cris/documentation/10-execution-plan.md`) stays frozen;
this file is the one that gets checked off from here on. ADR numbers below are
this repository's own (`docs/adr/0001-desktop-app.md` already existed for the
template's Todo example, so this plan's ADRs start at 0002).

---

## 1. What we are building

A desktop overlay for live conversations — meetings and interviews — that acts as a **memory assistant, not a teleprompter**. It listens, watches and accumulates context quietly, and answers only when the user asks for it with a shortcut.

> **Amplified 2026-10-29** by [ADR 0088](adr/0088-solo-sessions-are-a-session-kind.md) (implemented on `feat/desktop-solo-sessions`, not verified live): in a
> **solo session** (the person alone, microphone only) Yui also holds the person's own script and
> answers their own spoken questions when asked. It still never speaks unasked.

The product has four capabilities, and they are the reason the project exists:

1. **Prior material** — your notes, CV, figures and past decisions surface when they apply.
2. **Meeting thread** — what was said, who said it, what was left open.
3. **Live checklist** — what you must not forget to say or ask.
4. **Lookup on the fly** — a concept, name or number that just came up.

The technical idea underneath is a **single context thread** that fuses what the app hears, what it sees, and what it knows about you. In the previous implementation those were three disconnected things, which is why it felt blind and forgetful.

The overlay is visible to its owner and **excluded from screen capture**, so it does not appear in the shared screen. That behaviour is the most valuable thing being rebuilt and it is verified, not assumed.

## 2. Where this comes from

A previous implementation exists at `cheating-daddy-cris` (GPL-3.0, a fork of `sohzm/cheating-daddy`). It was run in real sessions, measured, and audited. **It is closed for feature work.** What survives is knowledge, not code:

| Document (in the old repository)   | What it gives you                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `09-reimplementation-reference.md` | **The specification.** Behaviour, acceptance criteria, budgets, licence rules. The primary input to every phase below.     |
| `03-decisions.md`                  | 31 decisions with their reasoning, including the ones that were reversed. Consult whenever something here looks arbitrary. |
| `08-shipped.md`                    | What was measured rather than estimated — the numbers in §7 of this plan.                                                  |
| `07-backlog.md`                    | Understood but unbuilt work, and why it was deferred.                                                                      |
| `01-current-state.md`              | The findings the whole design rests on, if you want to challenge it.                                                       |

## 3. Non-negotiables

These are settled. Anything that contradicts them is a bug in the work, not a trade-off.

| #   | Constraint                                                                                                                                                                                                                         | Where it is specified                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| N1  | **Clean-room rebuild.** No code, test, asset, binary, prompt or comment from the old repository or its upstream. Implement from specifications and vendor documentation; do not open the old source while writing the replacement. | `09` §Licence — ADR-0002                                                                                                     |
| N2  | **Proprietary and private to start.** "All rights reserved", no MIT/Apache placeholder. A permissive licence is an intentional grant that cannot be recalled.                                                                      | `09` §Licence — ADR-0002 _Superseded 2026-10-27 by ADR 0086: published source-available under PolyForm Noncommercial 1.0.0._ |
| N3  | **Reactive, never proactive.** The app accumulates context silently and answers on an explicit shortcut. No answer per conversational turn, no timed screenshots.                                                                  | D1                                                                                                                           |
| N4  | **The overlay must be capture-excluded, and it must be tested.** Never accepted on code review alone.                                                                                                                              | `09` §1                                                                                                                      |
| N5  | **Channel labelling, not diarisation.** `them` and `me` come from the physical audio source.                                                                                                                                       | D6                                                                                                                           |
| N6  | **A confidential profile never leaves the machine** — it fails loudly rather than falling back to the cloud.                                                                                                                       | D13                                                                                                                          |
| N7  | **Raw events are the durable truth.** Append-only log; the UI projects, it does not store.                                                                                                                                         | D26                                                                                                                          |
| N8  | **The stable payload prefix never depends on the clock or the conversation.** Breaking it degrades cost and latency silently.                                                                                                      | `09` §5                                                                                                                      |

## 4. The stack, decided

| Layer         | Choice                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| Shell         | Electron, pinned exactly to `44.1.1`                                                                  |
| Structure     | Kaipu Record shape: `src/main` / `src/preload` / `src/renderer` / `src/shared`, inside `apps/desktop` |
| Language      | TypeScript, ESM, strict                                                                               |
| UI            | React 19, feature folders, CSS modules, shared tokens                                                 |
| Build         | `electron-vite`, `electron-builder`                                                                   |
| Model runtime | TanStack AI behind the provider port, exact pinned version                                            |
| Repo          | bun workspaces + catalog, turbo, release-please                                                       |
| Quality       | oxlint + oxfmt, vitest, Playwright for the overlay                                                    |

Full rationale: ADR-0003. The general-knowledge hub carries the product-agnostic patterns (`general-knowledge/desktop/*`); do not re-derive them here.

## 5. Milestones

Five milestones. Each answers a question you can demo.

| Milestone                                    | Question it answers                                                                                   | Phases |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------ |
| **M1 — It hides**                            | Is there a window that stays on top, disappears from screen capture, and obeys shortcuts?             | 0–3    |
| **M2 — It hears and shows**                  | Does it capture both audio channels with honest status, transcribe them, and paint a readable thread? | 4–7    |
| **M3 — It remembers and answers**            | Does an explicit Ask produce a grounded answer, and does the session feed the next one?               | 8–9    |
| **M4 — It ships**                            | Can someone else install it, trust it, and receive updates?                                           | 10     |
| **M5 — It runs alone and crosses languages** | Local models as an independent capability, then translation.                                          | 11–12  |

M1 is the highest-risk milestone and the cheapest to abandon on. If the protected overlay cannot be made to work on the target OS versions, the product does not exist — so it is built and verified before anything is stacked on it.

**Environment constraint recorded 2026-09-03:** this repository is built from a
macOS (Darwin) development machine with no Windows or Linux hardware available
to the agent driving the build. Phase 2's "every supported OS" exit criterion
can only be _locally, manually_ verified on macOS here; Windows/Linux get an
automated CI attempt (screen-capture behaviour is not reliably testable
headless — see the Phase 2 entry below) plus a written manual checklist for a
human with that hardware to run before release. This does not relax N4; it
states plainly which verification this environment can and cannot produce.

---

## 6. Phases

Each phase states its goal, what it delivers, what to read, and how you know it is finished. **A phase is not done until its exit criteria are demonstrated, not argued.**

### Phase 0 — Repository and provenance foundation

**Goal:** the repository is legally clean and mechanically gated before a single feature line exists.

**Deliverables**

- [x] New private repository, proprietary notice ("All rights reserved"). — already private (`csdev19/invisible-assistant`); `LICENSE` + `package.json#license` updated 2026-09-03.
- [x] ADR-0002: the clean-room policy, transcribed from `09` §Licence with its six rules.
- [x] ADR-0003: stack and Electron pin, with the reason for `44.1.1` exactly.
- [x] Provenance ledger opened (§9 of this plan) with its first rows. — `docs/provenance-ledger.md`.
- [ ] Monorepo skeleton: bun workspaces + catalog, turbo, release-please, oxlint/oxfmt, TypeScript strict. — workspaces/catalog/turbo/oxlint/oxfmt/TS already present from the template; release-please being added.
- [ ] `verify` script (`oxlint` + `oxfmt --check` + `check-types` + `vitest run`), wired to `lint-staged` pre-commit and pre-push, identical in CI.
- [ ] CI matrix over the target operating systems.

**Read:** `09` §Target stack, §Licence.

**Exit criteria:** CI green on an empty app; a deliberate lint error and a deliberate type error each fail the pipeline; `git log` shows no file imported from the old repository.

---

### Phase 1 — Application shell

**Goal:** an Electron application that boots, with the process boundary right the first time.

**Deliverables**

- [x] `electron-vite` dev/build/preview working.
- [x] `src/main` with one `register*(…)` per subsystem, all called inside `app.whenReady()`.
- [x] `contextIsolation: true`, `nodeIntegration: false`, a single typed `contextBridge` API.
- [x] `IPC_CHANNELS` const and shared types in `src/shared` as the source of truth.
- [x] Electron fuses set as specified.
- [x] Playwright launching the built app and asserting the window exists.

**Read:** `09` §Target stack, §10 (fuses); `general-knowledge/desktop/main-process-architecture.md`, `ipc-contract.md`.

**Exit criteria:** the renderer cannot reach Node; every IPC call is typed end to end; the Playwright smoke test runs in CI.

---

### Phase 2 — Protected overlay ⚠ highest risk

**Goal:** the window that is visible to its owner and absent from screen capture.

**Deliverables**

- [x] Frameless, transparent, shadowless window with persisted size/position and minimum-size floors.
- [x] `setContentProtection(true)` immediately after construction.
- [x] Per-platform supporting behaviour: always-on-top level, visible on all workspaces including full-screen, skip taskbar, hidden in Mission Control.
- [x] Hide/restore without stealing focus (`showInactive`).
- [x] The four-step acceptance test, automated where possible and a written manual checklist where not. — automated suite written and correctly gated; **demonstrated with real evidence on macOS by the product owner** (see below), automated steps 2/3 still pending a normal interactive session.
- [x] A development-only control build that disables protection, for the negative case.
- [x] A runtime debug/demo toggle that temporarily suspends protection for screenshots/recordings, with mandatory guardrails (not persisted, unmissable in-window indicator) — ADR-0008, added after this phase's real-world verification surfaced the need.

**Read:** `09` §1 in full.

**Exit criteria:** on **every** supported OS: the overlay is visible over a full-screen meeting app; a full-display capture does not contain it; the control build _does_ appear in the same capture path; hide, restore and screenshot do not move focus. Recorded with evidence, per OS and Electron version.

**Status 2026-09-03: exit criteria demonstrated on macOS, by the product owner, from their own
interactive session.** The automated agent environment could only get partial automated evidence
(see the [archived Phase 2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) for the full account) and explicitly asked for a human run
before this phase could be considered done. That run happened: a real Google Meet call was screen-
shared while the overlay sat on top of the shared content, and the resulting call screenshots show
no trace of it; a phone photo of the physical laptop screen, taken at the same time, shows the
overlay genuinely present and enlarged across the display. Both pieces of evidence are recorded in
the [archived human-verification entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#human-verification-2026-09-03). **Phase 3 is unblocked.**

Two things stay open, not because the phase failed but because they were never in scope for a
one-person verification pass: (1) the automated `bun run test:e2e:overlay` suite's steps 2/3 (the
scripted `desktopCapturer`-based capture-exclusion check) still cannot run from this agent
environment — see the entry below and the addendum this same date; a future contributor with a
normal interactive session can re-attempt it, but it is no longer blocking. (2) Windows/Linux are
still unverified on real hardware (recorded since Phase 0) — the manual checklist
(`apps/desktop/docs/overlay-acceptance-checklist.md`) is what a person with that hardware runs
before a release ships there.

**If this fails on a platform:** stop and escalate for that platform specifically. Do not ship a
release for an OS this phase's checklist has not actually been run on.

**Environment note:** local, hands-on verification happens on macOS only (§5). Windows/Linux verification is CI-attempted plus a manual checklist for release — flagged loudly if CI cannot exercise real capture-exclusion behaviour headlessly. **2026-09-03 addendum:** even macOS-local verification turned out to need a real interactive session — the automated agent environment that built this phase is a distinct case CI itself would likely also hit (see the [archived Phase 2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk)), not merely a Windows/Linux gap.

---

### Phase 3 — Shortcuts and click-through

**Goal:** the overlay is operable while another application owns the keyboard.

**Deliverables**

- [x] Global shortcut subsystem with persistence, an editor UI, and re-registration after a window that suspends shortcuts is destroyed. — Kaipu's `src/main/shortcuts/global-shortcuts.ts` pattern, reused per ADR-0005.
- [x] The documented default set per platform — six actions, not the spec's full seven: emergency erase is dropped (ADR-0009) and the three session/answer-thread actions don't exist yet (Phases 6-8). See the [archived Phase 3 scoping](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#scope-decided-before-writing-any-code) for the explicit scoping.
- [x] Click-through with a single authoritative main-process boolean, `setIgnoreMouseEvents(true, { forward: true })`, announced over IPC, visually unambiguous. "Off automatically when leaving the live view" is deferred — there is no live session view yet (Phase 7); see the [archived Phase 3 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-3--shortcuts-and-click-through).
- [x] A decision on the emergency-erase shortcut: **dropped** — ADR-0009.

**Read:** `09` §8.

**Exit criteria:** every shortcut fires while a different app is focused; enabling click-through lets clicks reach the app underneath and the state is visible; leaving the live view restores interactivity — demonstrated for the parts of this criterion that exist yet (there is no live view to leave until Phase 7). See the [archived Phase 3 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-3--shortcuts-and-click-through) for full evidence.

**Status 2026-09-03: exit criteria demonstrated** (scoped as above). `bun run verify` clean; `apps/desktop`'s
`test:e2e` (Phase 1 smoke test) passes against the app with the new subsystems wired in; `test:e2e:overlay`
(Phase 2's acceptance suite) re-run for regression purposes, unchanged from Phase 2's own documented result
in this environment (2 passed, 4 skipped with the same diagnostic — not a new problem). **Phase 4 is
unblocked.**

---

### Phase 4 — Permissions, capture and honest status

**Goal:** two independent audio channels, and a UI that never lies about what is being recorded.

**Deliverables**

- [x] Permission subsystem: check, request, open system settings — per platform. — Kaipu's `src/main/permissions.ts` shape (four-state `PermissionState`, not Kaipu's boolean), reused per ADR-0005.
- [x] First-run onboarding that provokes each prompt explicitly and shows the real result, re-enterable from Settings.
- [x] System/call audio and microphone acquired independently, per-platform paths, each with its own failure handling. macOS's real path verified directly against Electron's own pinned `v44.1.1` docs — no `SystemAudioDump`-style binary. Windows implemented per the same docs, unverified on real hardware.
- [x] `captureState` reported consistently **on every platform** — one pure function (`computeCaptureChannelState`), same inputs/outputs shape regardless of platform.
- [x] Two live meters, `MIC` and `SYS`, driven by real captured audio (real microphone confirmed in this environment; system audio blocked here on two evidenced, distinct grounds — see the [archived Phase 4 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status)).
- [x] Audio mode preference: system only, microphone only, both.
- [x] Capture display chosen in preferences, never at session start — satisfied by construction (no session-start flow exists yet).

**Read:** `09` §2, §3 (display choice); `general-knowledge/desktop/permissions-and-onboarding.md`.

**Exit criteria:** denying the microphone at OS level shows "denied" and the app never claims to record it; both meters move with real sound on each platform; no dialog appears at session start.

**Status 2026-09-03: exit criteria demonstrated for the microphone channel with real evidence in this
environment** (real permission status, a real `getUserMedia` stream, real non-zero RMS levels over 1.5s).
**System/call audio's real Electron 44.1.1 path is implemented and documented, but this environment could
not demonstrate it working end to end** — see the [archived Phase 4 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status) for the exact two-stage
finding (a missing macOS entitlement on the unpackaged binary, then a native OS permission dialog that
this automated process tree cannot get resolved, the same class of environment wall Phase 2 hit for
window compositing/focus). Denying the microphone at OS level is unit-tested exhaustively
(`permission-status.test.ts`, `capture-state.test.ts`) to render "denied," never "active." **Phase 5 is
unblocked** — Phase 5 does not depend on system-audio capture actually running in this environment, only
on the pure core package it builds having no Electron dependency at all.

---

### Phase 5 — The core package

**Goal:** the pure domain, independently written, with its own tests.

**Deliverables**

- [x] A workspace package with **no** `electron` import, no `process.platform` read, and its filesystem root injected. — `packages/overlay-core`, asserted by a real test scanning the source tree, not just claimed.
- [x] Event log: append-only, one JSON object per line, tolerant of a truncated final line. — `event-log.ts`, crash-mid-write test truncates a real file mid-line.
- [x] Session context and the event union as a TypeScript discriminated type. — `session-context.ts`.
- [x] Thread projection: merge adjacent same-speaker fragments, attach a recent screenshot to the next question. — `thread-view.ts`, 8s/30s windows per `09` §4.
- [x] VAD per channel with pre-roll and a length-based cut, **thresholds chosen by new benchmarking** — not carried over. — `vad.ts`; see the [archived Phase 5 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-first-the-freshly-derived-vad-thresholds) for the full first-principles derivation of every threshold.
- [x] Level metering with decay, so a stopped channel falls to zero instead of freezing. — `level-meter.ts`.
- [x] Echo detection that flags and never deletes, and keeps the flagged turn out of what the model reads. — `echo-filter.ts`, D23.
- [x] Hallucination filtering for silence-invented text and bracketed non-speech tags. — `transcript-filter.ts`, D25.
- [x] A fresh benchmark tool with its own fixtures. — `bench/`, scoped to VAD/echo/hallucination (no transcription model exists yet — see the [archived Phase 5 "Scoping note"](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#scoping-note-no-transcription-model-exists-yet).

**Read:** `09` §3, §4, §12; D5, D22, D23, D25.

**Exit criteria:** the package builds and tests standalone with no Electron present; a crash mid-write costs at most the last line; the benchmark produces the numbers the latency budget is set from.

**Status 2026-09-03: exit criteria demonstrated.** `cd packages/overlay-core && bun run test` passes
standalone (190 tests, 11 files) with nothing else running; `bun run verify` (root) clean, exit 0;
`bun run bench` prints real measured numbers (pre-roll capture, D22 length-cut timing, silence-end
detection latency, echo/hallucination-filter accuracy — 100% on this phase's own fixtures). The
real headline finding is the VAD threshold derivation itself — see the [archived Phase 5
entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-first-the-freshly-derived-vad-thresholds), especially its explicit statement that real-speech validation of those thresholds is **not
yet done** (no speech corpus in this environment) and is Phase 7+'s natural follow-up once real
captured audio exists. `apps/desktop` untouched. **Phase 6 is unblocked.**

---

### Phase 6 — Profiles and the payload contract

**Goal:** the assistant knows who you are and what this meeting is.

**Deliverables**

- [x] Profile = folder of markdown, folder is the source of truth. — `packages/overlay-core/src/profile.ts`.
- [x] Frontmatter with exactly three managed keys — `name`, `confidential`, `model` — preserving unknown hand-written keys. — `frontmatter.ts`, a hand-written parser (no YAML dependency).
- [x] Base instructions that make it a memory assistant, and say so when something is not in the notes rather than inventing it. — `base-instructions.ts`, authored fresh (no prior text existed to carry over — see the [archived Phase 6 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-base_instructions-content-and-the-reasoning-behind-its-wording)).
- [x] Context files, checklist with stable ids, `history.md`. — `profile.ts` (notes/history primitives), `checklist.ts` (content-derived stable ids).
- [x] Atomic revisioned writes and a guarded delete. — `atomic-file.ts` (SHA-256-content-hash revision fingerprint), `deleteProfile`/`deleteNote` both require `confirmed: true`.
- [x] Bootstrap of two default profiles on first run. — `bootstrap.ts`, idempotent, `interview`/`meeting` per D7.
- [x] Payload assembly: stable prefix (instructions → notes → checklist), volatile suffix (transcript → image → question). — `payload.ts`, the N8 pinning test in `payload.test.ts`.
- [x] Profile editor UI over that contract, with validation in the main process. — `apps/desktop/src/renderer/src/features/profiles/*`, `src/main/ipc/profiles.ipc.ts`.

**Read:** `09` §5; D7, D30, D31, D16.

**Exit criteria:** a test pins the stable prefix and fails if anything time- or conversation-dependent enters it; editing a profile by hand on disk and in the editor converge; deleting is guarded; a crash during a write never leaves a truncated profile.

**Status 2026-09-03: exit criteria demonstrated.** `payload.test.ts`'s "N8 pinning test" describe block
pins the stable prefix byte-identical across two calls with different volatile input, and includes a
negative control (a deliberately broken assembler) proving the pin can actually fail.
`profile.test.ts`'s "hand-edit / app-edit convergence" block and `profiles.ipc.test.ts`'s full round
trip demonstrate hand-disk-edit and app-edit converging through the same read path. `deleteProfile`/
`deleteNote` both throw unless called with `confirmed: true`, and the desktop editor never calls
either without a real confirm dialog first. `atomic-file.test.ts`'s crash-mid-write test proves a
torn temp file never replaces a good target document. **Phase 7 is unblocked.**

---

### Phase 7 — The live session thread

**Goal:** you can read the meeting as it happens.

**Deliverables**

- [x] React conversation bubbles rendered from the projection, not from raw events. — `apps/desktop/src/renderer/src/features/thread/thread-view.tsx`, one component per row kind.
- [x] Speech turns labelled by channel, screenshot thumbnails, ask/answer pairs, non-fatal notices. — `speech-bubble.tsx`, `screenshot-thumbnail.tsx`/`screenshot-image.tsx`, `ask-bubble.tsx`, `checklist-notice.tsx`; the echo flag renders inline as the one "notice" the current event union carries.
- [x] Manual screenshot shortcut; screenshots stored as files with a relative reference in the event. — `src/main/capture/screenshot-capture.ts` + `src/main/thread/screenshot-store.ts`, `Cmd/Ctrl+Enter` (`captureScreenshot` action), `imageRef` genuinely relative (`screenshots/<file>.png`).
- [x] Answer navigation and thread scrolling by shortcut. — `previousAnswer`/`nextAnswer` (`Cmd/Ctrl+[`/`]`), `scrollThreadUp`/`scrollThreadDown` (`Cmd/Ctrl+Shift+Up/Down`), `ThreadView`'s imperative handle.

**Read:** `09` §4.

**Exit criteria:** the live view and a stored session render identically from the same events; the thread stays readable through a long meeting; screenshots never enter the event log as base64.

**Status 2026-09-04: exit criteria demonstrated.** `thread-view.equivalence.test.tsx` feeds the same
fixture events one at a time into `<ThreadView>` (live) and, separately, writes them to a real JSONL
file via `overlay-core`'s `event-log.ts`, reads them back, and feeds that array into the same
component in one shot (stored) — the normalized markup is byte-identical. `event-log.test.ts`'s
"screen events never carry base64 into the log" block appends a real manual-screenshot `ScreenEvent`
and asserts the raw JSONL line contains no `data:`/`base64` and stays under 200 bytes.
`thread-view.performance.test.tsx` proves "stays readable through a long meeting" directly: an early,
finalized row's `data-render-count` never increases across 49 further, unrelated appends, while a row
that genuinely changes (a same-speaker merge at the tail) does re-render — see the [archived
Phase 7 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-7--the-live-session-thread) for the full approach (value-based `React.memo` per row, not a virtualized list) and its
reasoning. There is no real session lifecycle yet (Phase 9) — the running app's own thread accumulates
in one fixed placeholder event log, not a per-session folder; see the [archived Phase 7 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-7--the-live-session-thread) for the exact
Phase 8/9 seams this leaves (session-start branch in the `Cmd/Ctrl+Enter` handler, and the
`imageRef`/screenshots-root re-rooting Phase 9 needs to do). **Phase 8 is unblocked.**

---

### Phase 8 — Reasoning end to end

**Goal:** an explicit Ask produces a grounded answer.

**Deliverables**

- [x] The provider port, with the model runtime behind it. — `packages/overlay-core/src/provider-port.ts` (pure, SDK-agnostic event union) + `apps/desktop/src/main/ai/gemini-provider.ts` (the concrete implementation).
- [x] TanStack AI wired in the main process; exact pinned version; adapter integration tests as the upgrade gate. — `@tanstack/ai@0.53.0`, real `chat()` + real `toolDefinition()` driven end to end in `gemini-text-adapter.test.ts`/`gemini-provider.test.ts`, only the `@google/genai` SDK client faked.
- [x] One cloud adapter (Gemini first) and the IPC chat transport feeding streamed state to React. — `gemini-text-adapter.ts` (hand-written, against `@google/genai`'s real shape) + `apps/desktop/src/main/ipc/ask.ipc.ts` + `apps/desktop/src/renderer/src/features/ask/use-ask.ts` (a deliberate `useChat()` **equivalent**, not the literal hook — see the [archived Phase 8 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-8--reasoning-end-to-end) for why).
- [x] Two independent axes — transcription and reasoning — selectable, with the per-profile model override. — `packages/overlay-core/src/reasoning-selection.ts`; the Settings UI shows both. `gemini-live` transcription is still honestly labelled not-yet-functional; `local-llama` reasoning now resolves to a real local `ProviderPort` (Phase 11 — see the interface note below) that refuses with a stated, honest reason until a catalog entry is verified and on disk, rather than the earlier hardcoded "not built yet".
- [x] The confidential hard stop: a confidential profile with no local reasoning available refuses to run. — `packages/overlay-core/src/confidential-policy.ts` (a branded-token gate — structurally, not just conventionally, unbypassable) + `reasoning-session.ts`; tested at both the pure-package and the real `apps/desktop` composition level (`reasoning-provider.test.ts`), proving the real Gemini SDK client/provider are never constructed, not merely that their result is discarded.
- [x] Credentials in `safeStorage`, never plaintext on disk. — `apps/desktop/src/main/ai/credentials-store.ts`; the one piece of this phase demonstrated **fully, for real** (`e2e/credentials-safe-storage.spec.ts`, both tests passing against the real OS keychain in this environment).
- [x] One safe read-only tool, to prove the tool path. — `searchProfileNotes` (`packages/overlay-core/src/profile-notes-tool.ts`, wired as a real Zod `toolDefinition().server(...)` in `gemini-provider.ts`), its round trip proven against the real `chat()` engine with a scripted Gemini SDK response.
- [x] Prompt-caching verification per ADR-0007 — **the verification procedure is implemented and runnable, not yet run**: `apps/desktop/src/main/ai/prompt-caching-verification.test.ts`, gated on `GEMINI_API_KEY` (absent in this environment, per this phase's own central constraint), one command for a human to run once a key exists (`bun run test:prompt-caching`). No cost/latency claim is written down anywhere in this phase's own docs as a result.

**Read:** `09` §6 in full.

**Exit criteria:** an Ask during a live session returns an answer grounded in the profile and the thread; a confidential profile pointed at the cloud fails with a clear message and sends nothing; killing the app leaves no key in a readable file.

**Explicitly out of scope here:** autonomous agents, MCP, sandbox/code mode, external durable-thread persistence, realtime voice. They create a second capture or thread authority beside the event log.

**Status 2026-09-04: exit criteria demonstrated for every slice this environment can demonstrate; the
literal live network round-trip cannot be, honestly, per this phase's own central constraint — there is
no `GEMINI_API_KEY` anywhere in this environment, and none was provided.** The confidential hard stop is
demonstrated for real and is structurally unbypassable (a branded token only an allowed gate decision can
produce). `safeStorage` credential storage is demonstrated **fully, for real**, against the real OS
keychain, in this environment — the headline finding of this phase, given equal weight to the network
gap. The full TanStack AI + Gemini adapter + one-tool wiring is proven against the real, installed
`@tanstack/ai@0.53.0` engine with only the `@google/genai` SDK client faked — including a genuine
packaging-level finding (`@tanstack/ai` is ESM-only with no CommonJS export condition, which broke the
real packaged app at runtime until excluded from `externalizeDepsPlugin`'s externalization and bundled
directly — see the [archived Phase 8 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-tanstackai-is-esm-only-and-this-apps-main-process-is-commonjs) for the full account; this is the practical, empirical
form of the same CJS/ESM question D10 originally raised and `09` §6 assumed was already resolved by this
app's stack). **Phase 9 is unblocked.**

---

### Phase 9 — Persistence and the post-session loop

**Goal:** the session survives, and it makes the next one better.

**Deliverables**

- [x] Session = folder: metadata written atomically and rarely, events appended. — `packages/overlay-core/src/session-store.ts`.
- [x] Human-readable transcript regenerated from the log, never the reverse. — `packages/overlay-core/src/transcript-md.ts`.
- [x] History view over stored sessions, using the same projection as the live view. — `apps/desktop/src/renderer/src/features/history/history-page.tsx`, reuses `<ThreadView>`/`projectThread` directly.
- [x] Digest: agreements, open items, names and roles, figures and dates — only what was said. — `packages/overlay-core/src/digest.ts`.
- [x] Digest appended to the profile's `history.md`, trimmed so the cached prefix cannot grow without bound. — `appendDigestToHistory`, D17's N=20 default, configurable.
- [x] Digest runs **detached from session close**, marked explicitly as pending, with an attempt cap. — `SessionManager.closeSession`/`resumePendingDigests`, D24's `SessionDigestState` (cap 3).
- [x] Confidential profiles route their digest to local reasoning. — reuses Phase 8's `resolveReasoningAccess`/`createReasoningProvider` gate directly (no second check); refused today since local reasoning (Phase 11) does not exist yet, honestly, same as Ask.

**Read:** `09` §7; D17, D24, D26.

**Exit criteria:** closing a session is instant regardless of digest latency; killing the app mid-digest leaves work that resumes and never double-charges; the second session with a profile visibly knows about the first.

**Status 2026-09-04: exit criteria demonstrated for every slice this environment can honestly demonstrate.**
The digest call is built for real through Phase 8's provider port and tested exclusively against a
mocked/scripted response — never a real network call, the same central constraint Phase 8 already
carried. `packages/overlay-core/src/post-session-loop.integration.test.ts` demonstrates the headline exit
criterion directly: a real session closes, a mocked digest lands real text in a real profile's
`history.md`, and a second real session's `assembleStablePrefix` (Phase 6, untouched) contains it.
"Close is instant" is proven structurally, not by timing: `SessionManager.closeSession`'s own test injects
a digest promise that never resolves and still passes. "Resumes and never double-charges" is proven by a
real `bootstrap()`-equivalent resume scan across two simulated launches. The confidential-digest refusal
reuses Phase 8's real `createReasoningProvider` gate directly, proven never to construct a real adapter —
zero new confidential-checking logic. See the [archived Phase 9 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the full account,
including the explicit reasoning on why `history.md` trimming does not put Phase 6's N8 pinning test at
risk. **Phase 10 is unblocked.**

---

### Phase 10 — Shippable

**Goal:** someone who is not you can install it and keep it updated.

**Deliverables**

- [ ] Stable reverse-DNS bundle identifier, set before the first build.
- [ ] macOS: hardened runtime, entitlements, Developer ID signing, notarisation, `${arch}` in artifact names, usage-description strings including screen recording.
- [ ] Windows and Linux targets.
- [ ] Auto-update with a decided hosting target and a status surface in the UI.
- [ ] **Provenance attestation** recorded before the first external binary: no code from the old repositories is included.
- [ ] IP/software-licensing review completed.
- [ ] Privacy decisions implemented: retention for sessions, screenshots and logs; whether a transport log ships at all; telemetry scope with transcript content excluded from error reports.

**Read:** `09` §10, §11; §9 of this plan.

**Exit criteria:** a signed, notarised build installs on a clean machine with no Gatekeeper warning; an update is delivered and applied; the attestation and the ledger are complete.

---

### Phase 11 — Local models

> **Phase 11 status banner (checked 2026-10-16).** Everything below that mentions Whisper, `whisper-process.ts`,
> `whisper-catalog.json` or "local Whisper" is history: ADR-0025 removed Whisper, so transcription is Parakeet v3 only
> (ADR-0022) through sherpa (`apps/desktop/src/main/transcription/sherpa-process.ts`). The "Blocked by O1 / do not start"
> line is stale: O1 was closed by ADR-0012 and engines now ship inside the app (ADR-0024), which replaces the
> "own release channel for runner binaries" deliverable. In-app weight download with checksums and resume is built
> (`model-download.ts`, `parakeet-download.ts`). The guided-setup deliverable was not built as written; the first-run
> setup wizard covers readiness and download instead. The unchecked boxes below were not re-audited item by item;
> current behaviour: `apps/documentation/src/content/docs/desktop/`.

**Goal:** transcription and reasoning can run entirely on the machine, as two independent capabilities.

**Blocked by:** the binary hosting decision (§8, open decision O1). Do not start until it is closed. — **Closed by ADR-0012, accepted 2026-09-05.** Design for the first slice (audio → local Whisper → `ME`/`THEM` bubbles): `docs/specs/2026-09-04-live-transcription-pipeline-design.md`.

**Interface note (2026-09-07):** while this phase ran, the product's interface moved from one tabbed overlay window to **two surfaces** — a normal base app window (sidebar: Home, Profiles, History, Settings, Shortcuts; Home is "Start a session") and a session window (widget + panel) that floats over the call and owns capture for the session's lifetime. Both windows are content-protected through the same gate. The Overlay tab, the capture card and the standalone Start/Stop capture controls no longer exist, so any deliverable below that assumed them should be read against the new surfaces. `session:start` now also carries a per-session `SessionSettings` object (`audioMode`, `captureDisplayId`, `transcriptionMode`, `reasoningMode`), which is where Plan 2's and Plan 3's per-session model overrides will land. Design: `docs/specs/2026-09-06-two-surface-session-flow-design.md` (implemented); record, gates and known gaps: the [archived "Phase 11 — Two-surface session flow" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--two-surface-session-flow).

**Interface note (2026-09-08):** **an ask now runs against the session's own profile, and the composer's profile picker is gone.** A session carries exactly one profile by construction (Home refuses to start without choosing one), so `AskPanel` reads `currentSession.profileSlug` rather than a list the long-lived panel window fetched once at mount — which could, and did, leave the composer pointing at a different profile than the session was using. Ask also gained a keyboard path (`askAboutTheCall`, `⌘⇧A`/`Ctrl+Shift+A`, fourteen shortcut actions now): main relays it to the panel, which runs the ask it already runs, and main substitutes a fixed instruction for the untyped question while assembling the same payload. `AskEvent.question` is `string | null` — `null` records "asked about the call", so the durable event says what was actually asked rather than the instruction the provider received. Phase 8's Ask deliverables are unchanged by this and stay ticked. Design: `docs/specs/2026-09-07-ask-about-the-call-design.md` (implemented); record, gates and known gaps: the [archived "Phase 11 — Ask about the call" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--ask-about-the-call).

**Interface note (2026-09-09): the reasoning half of local models is wired, but nothing in it can download or run a model yet.** `reasoningMode: "local-llama"` resolves to a real `ProviderPort` over a new `llama-server` child-process lifecycle (mirroring `whisper-process.ts`, with its own connection-refused-during-load readiness profile confirmed against a real Homebrew install), gated on the same `ReasoningAccessToken` the cloud path already requires; a text-only model given an image refuses, naming the cloud as the alternative, driven by a new `accepts` field on the catalog entry rather than a model name. `localReasoningAvailable` (`computeLocalReasoningAvailable`) is a real check — verified **and** on disk **and** the runtime binary present — against the entry Settings' new **Language model** control selects, and Home's session-start `local-llama` option is driven by the same flag instead of a hardcoded `disabled`. But the shipped `llm-catalog.json` carries two entries, both marked `verified: false` on purpose (no size or digest has been measured), so the availability check is correct to answer `false` in every real build today, and no task in this block ever calls `startLlamaServer` from a live session — spawning the child belongs to the block that measures the catalog first. A confidential profile still refuses the cloud exactly as before; only the reason changed, from "local reasoning does not exist" to "no local model is ready". Design: `docs/specs/2026-09-08-local-reasoning-design.md` (implemented — the wiring only); record, gates and known gaps — including that nothing installs the `llama-server` binary either, and the digest's global-preference-not-per-session-setting gap — plus the deliberate `b10865`/`0.4.0` invariant (two different facts about the same dependency, not a discrepancy to reconcile): the [archived "Phase 11 — Local reasoning" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--local-reasoning).

**Deliverables**

- [ ] Own release channel for the runner binaries, with checksums generated as part of that release. — Plan 1 stops at ADR-0012 Stage 1 (built locally by `apps/desktop/scripts/setup-local-runtimes.sh`); the release channel is Stage 2, scheduled with Plan 2.
- [x] Download with SHA-256 verification and resumable transfers. — **model weights only**; the runner binary is ADR-0012 Stage 2, above. `apps/desktop/src/main/transcription/model-download.ts` streams into `<file>.partial`, resumes with a `Range` request (truncating and restarting when the host answers `200` instead of `206`), hashes the whole file and only then renames it onto the real path; a checksum mismatch deletes the partial, a cancel or a transport error keeps it. `src/shared/models/whisper-catalog.json` is the single source of the pinned digests, sizes and revision — `setup-local-runtimes.sh` reads the same file, and a test asserts the script keeps no second table. **Not yet exercised against Hugging Face** (both models were already on this machine; every download test runs against a local `node:http` server). Record, gates and gaps: the [archived "Phase 11 — In-app model download" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--in-app-model-download).
- [x] Port allocation, process lifecycle, readiness waiting. — `apps/desktop/src/main/transcription/`: `runtime-locator.ts` (fixed `userData` layout, ADR-0012 Stage 1), `whisper-process.ts` (ephemeral port, `/health` polling, identity-checked orphan cleanup, coordinated quit) and `transcription-service.ts` (validated FIFO queue, session re-check, settle barrier). Demonstrated end to end against the real child in `e2e/transcription-replay.spec.ts` and in the manual session recorded in the [archived Phase 11 — Plan 1 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-manual-session).
- [ ] Two independent controls — transcription model, reasoning model — each showing selection, disk state, progress, startup error, and whether it will be used next session. — **the transcription half is done** (Plan 2): `ModelSection` in Settings shows every catalog entry's size and disk state, downloads/cancels/deletes, renders live progress, is disabled with a reason during a session, and carries the selection that `TranscriptionService` reads at each `start()` — so "Next session uses: …" is true of the next session rather than of the launch. **The reasoning half is now wired, but deliberately narrower** (Plan 4/local reasoning): `LanguageModelSection` in Settings shows every catalog entry's size (unmeasured, so "Size not verified yet") and language scope, and carries the selection `computeLocalReasoningAvailable` reads — but it offers **no Download** and **no progress**, because every catalog entry ships unverified and there is nothing to fetch; that surface is deliberately deferred to the task that measures the catalog rather than shipped reachable-but-broken. This deliverable stays open until reasoning gets a real download path too. Startup errors surface the same way as transcription's, through an honest refusal naming what is missing.
- [ ] Guided transcription setup: capture the user’s primary meeting language and accuracy-versus-resource preference, resolve them to a compatible catalog model, and keep an advanced per-session override. — Plan 3.

  Product direction, proposed form, integration points and acceptance criteria:
  [guided transcription setup roadmap](specs/2026-09-04-guided-transcription-setup-roadmap.md).

- [ ] Entitlement review: the JIT and library-validation relaxations these runtimes force. — untouched by Plan 1, which runs an unsigned locally built binary outside the app bundle; it belongs with ADR-0012 Stage 2.

**Read:** `09` §9.

**Exit criteria:** using local Whisper does not download or start a local LLM; an interrupted 1.6 GB download resumes instead of restarting; a corrupted binary is rejected by checksum.

---

### Phase 12 — Translate

**Goal:** the feature that does not exist yet anywhere.

**Blocked by:** its product semantics (§8, open decision O3).

**Deliverables**

- [ ] Source and target language, and when translation runs.
- [ ] The original `speech.text` retained; translated text and target language attached as optional metadata. **Never overwrite the source transcript.**
- [ ] Sidebar surface and its settings.

**Read:** `09` §Product contract, §4.

**Exit criteria:** the original transcript is byte-identical with translation on and off.

---

## 7. Budgets inherited on day one

Measured on an M4 Pro / macOS, not estimated. These are the starting targets; the new benchmark re-establishes them.

| Budget                                       | Value                                                        |
| -------------------------------------------- | ------------------------------------------------------------ |
| Whisper throughput (`large-v3-turbo`, Metal) | ~25× real time                                               |
| Whisper cost below ~27 s of audio            | Flat — one pass per 30 s window                              |
| End of sentence → answer on screen           | 6–9 s, accepted; the bottleneck is segmentation, not Whisper |
| Session digest                               | 8–25 s typical, 67 s worst observed                          |
| Event log                                    | ~44 KB per hour-long meeting                                 |
| Model disk                                   | 1.6 GB for `large-v3-turbo` alone                            |

Not yet measured anywhere, and needing a budget: memory and CPU with the overlay plus both local runtimes resident, and behaviour across a multi-hour session.

## 8. Open decisions

Each one blocks specific phases. Close it as an ADR in the new repository before that phase starts.

| #   | Decision                                                                                                                                                              | Blocks           | Status                                                                                                                                                                                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | **Native binary hosting** — own release channel, vendored in the installer, or user-supplied path. The new app cannot point at the upstream project's release assets. | Phase 11         | **Closed 2026-09-05 — ADR-0012:** built from pinned upstream tags by a repo script into a fixed `userData` layout for development; own-channel distribution with checksums and signing is a named second stage required before any external release. |
| O2  | **Data import** — migrate profiles and sessions from the old app's config directory, or start clean with an export path offered from the old app first.               | Phase 6, Phase 9 | **Closed 2026-09-03 — ADR-0006: start clean, no import.**                                                                                                                                                                                            |
| O3  | **Translate semantics** — provider or local model, when it runs, whether translations persist.                                                                        | Phase 12         | Open — decide before Phase 12                                                                                                                                                                                                                        |
| O4  | **Privacy and retention** — retention windows, whether a transport log ships, telemetry scope, emergency-erase policy.                                                | Phase 10         | Open — decide before Phase 10                                                                                                                                                                                                                        |
| O5  | **Locale** — English-only or i18n from the start. Retrofitting is expensive.                                                                                          | Phase 1          | **Closed 2026-09-03 — ADR-0004: i18n from the start, reusing `@invisible-assistant/i18n`.**                                                                                                                                                          |
| O6  | **Prompt caching** — never confirmed working end to end in the old app, so the cost model behind the latency budget is unverified.                                    | Phase 8          | **Closed 2026-09-03 — ADR-0007: verify explicitly in Phase 8, do not assume.**                                                                                                                                                                       |
| O7  | **Kaipu reuse approval** — Kaipu is MIT and reusable under its own terms with its notices, but clean-room rule 5 requires explicit approval per package.              | Phase 1, Phase 4 | **Closed 2026-09-03 — ADR-0005: approved for the permission subsystem and global-shortcut subsystem, scoped to exactly those two.**                                                                                                                  |

## 9. Provenance ledger

See `docs/provenance-ledger.md` (opened 2026-09-03, Phase 0).

## 10. How to work this plan

- **One phase at a time, in order.** The ordering is dependency-driven, not preference: every phase after 2 assumes a verified overlay, and every phase after 5 assumes a pure core.
- **Read the specification section before writing code**, and do not open the old implementation. That is clean-room rule 3, and it is also simply faster than reverse-engineering 1100 lines of mutable state.
- **Exit criteria are demonstrated, not asserted.** "It should work" closes nothing.
- **When something looks arbitrary, check `03-decisions.md` before changing it.** There is almost always a recorded reason, including for the decisions that were reversed.
- **When a decision is taken, write the ADR in the new repository.** This document is the plan; the ADRs are the record. Do not leave the new project citing a repository that no longer moves.
- **Update this file as you go** — check boxes, fill dates, move open decisions into ADRs. A plan nobody edits is a plan nobody follows.

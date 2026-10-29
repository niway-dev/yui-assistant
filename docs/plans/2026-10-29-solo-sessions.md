# Solo sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A session kind `solo` (the person alone, microphone only) that Home starts beside Start, that drops every "Them" surface on the rail, and that retargets the existing Assist button and shortcut at the person's own last question under the label "Help me".

**Architecture:** One optional field, `SessionSettings.kind`, frozen in `session.json` like every other session setting (absent = `call`). The kind's vocabulary lives in `overlay-core` (the pure domain package), next to the prompt strings that depend on it. `session:start` forces `audioMode: "microphone"` for solo. `runAsk` picks the assist instruction and appends a solo note to the stable prefix from a new `getSessionKind` dependency. The renderer reads the kind from `CurrentSession.settings` on Home, the rail, the composer and History. No new IPC channel, store or file.

**Tech Stack:** Electron 44.1.1 (main + React renderer), `packages/overlay-core` (pure TypeScript, vitest), `@invisible-assistant/i18n` (`en.json` / `es.json`, parity test), vitest + Testing Library (`renderWithProviders`, `installFakeApi`).

**Spec:** `docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md` §2–§3 and ADR-0088 (`docs/adr/0088-solo-sessions-are-a-session-kind.md`). Tracker: NIW2-553.

## Global Constraints

- `SESSION_KINDS = ["call", "solo"] as const`; absent kind means `call` everywhere (stored sessions keep their meaning; no migration).
- A solo session stores `audioMode: "microphone"` whatever the draft carried; the system channel is never requested.
- In a call session every prompt string, label and surface stays byte for byte as today (`composeInstructions` output, `ASSIST_ME_INSTRUCTION`, "Assist me").
- The solo prompt strings are exactly the two blocks in the spec §3 (`SOLO_ASSIST_INSTRUCTION`, `SOLO_SESSION_NOTE`); the note sits after the core text and before `## Profile instructions`.
- "Start solo" goes through Home's `requestStart`, so the visible-in-share confirmation (ADR-0066) applies; ⌘⏎ stays bound to the primary Start (kind `call`).
- No new global shortcut (ADR-0049). No OS-native popup (ADR-0073).
- UI copy (en / es): "Start solo" / "Iniciar solo"; "Just you and Yui · mic only" / "Solo tú y Yui · solo micrófono"; "Help me" / "Ayúdame a pensar"; the Help me description "Answer the question you just asked yourself, or help with what you were reaching for, from what you said and your profile. No screenshot is taken." / "Responde la pregunta que acabas de hacerte, o ayuda con lo que buscabas, a partir de lo que dijiste y tu perfil. No se toma captura."; rail audio header in solo "ME" / "YO"; History chip "Solo" / "Solo".
- Every new string is an i18n key in both catalogs (the parity test fails otherwise). Tests read copy through `messages.en.<group>`.
- Conventional Commits (`feat(overlay-core): …`, `feat(desktop): …`, `feat(i18n): …`, `docs(desktop): …`); lefthook pre-commit runs `oxfmt --write` and `oxlint` on staged files.
- Tests: `cd packages/overlay-core && bunx vitest run <path>`; `cd apps/desktop && bunx vitest run <path>`; `cd packages/i18n && bunx vitest run`.
- Work only in this worktree. Never `git stash`.

## Review Focus

1. A `session.json` written before this plan (no `kind`) must read as `call` in `readSessionSettings`, `getCurrentSession` and History. Test in Task 2.
2. A solo start whose draft carried `audioMode: "both"` must be stored as `microphone` and broadcast as such, so the rail's capture owner never opens the system stream. Test in Task 2.
3. `composeInstructions` and `runAsk` with no `getSessionKind` (older callers, tests) must behave exactly as today. Tests in Tasks 1 and 3.
4. Continuing a solo call (ADR-0083) must keep kind `solo` (the stored settings are reused; nothing re-validates them). Test in Task 2 (session.ipc `session:continue` on a stored solo session reports kind `solo`).
5. The visible-in-share dialog opened by "Start solo" and cancelled must start nothing, and confirmed must start with kind `solo`, not `call`. Test in Task 4.

---

### Task 1: The session kind and the solo prompt strings (overlay-core)

**Files:**

- Modify: `packages/overlay-core/src/session-store.ts` (add the kind vocabulary near `SessionMetadata`)
- Modify: `packages/overlay-core/src/session-store.test.ts`
- Modify: `packages/overlay-core/src/core-instructions.ts:60-100`
- Modify: `packages/overlay-core/src/core-instructions.test.ts`

**Interfaces:**

- Produces (session-store.ts):
  ```ts
  export const SESSION_KINDS = ["call", "solo"] as const;
  export type SessionKind = (typeof SESSION_KINDS)[number];
  export const DEFAULT_SESSION_KIND: SessionKind = "call";
  export function isSessionKind(value: unknown): value is SessionKind;
  /** The kind a settings record runs with: its `kind` when valid, else `call`. Accepts `undefined`/`null`/anything. */
  export function sessionKindOf(settings: { kind?: unknown } | null | undefined): SessionKind;
  ```
- Produces (core-instructions.ts):

  ```ts
  export const SOLO_ASSIST_INSTRUCTION: string; // spec §3, verbatim
  export const SOLO_SESSION_NOTE: string;       // spec §3, verbatim, starts with "## Session"
  export interface ComposeInstructionsInput { locale: string; profileInstructions: string | null; sessionKind?: SessionKind }
  ```

  `composeInstructions` output for `sessionKind` absent or `"call"` is unchanged. For `"solo"`: `${core}\n\n${SOLO_SESSION_NOTE}\n\n## Profile instructions\n…` (and `${core}\n\n${SOLO_SESSION_NOTE}\n\n${GENERAL_ASK_NOTE}` when `profileInstructions` is `null`).

- [ ] **Step 1: Write the failing tests**

`session-store.test.ts`:

```ts
describe("sessionKindOf", () => {
  it("reads call for an absent, unknown or missing kind and solo for solo", () => {
    expect(sessionKindOf(undefined)).toBe("call");
    expect(sessionKindOf({})).toBe("call");
    expect(sessionKindOf({ kind: "party" })).toBe("call");
    expect(sessionKindOf({ kind: "solo" })).toBe("solo");
    expect(isSessionKind("call")).toBe(true);
    expect(isSessionKind("Solo")).toBe(false);
  });
});
```

`core-instructions.test.ts`, inside `describe("composeInstructions")`:

- "is unchanged for kind call and for no kind": `composeInstructions({ locale: "en", profileInstructions: "x" })` equals the same call with `sessionKind: "call"`, and neither contains `SOLO_SESSION_NOTE`.
- "inserts the solo note between the core and the profile instructions for kind solo": indexes of `"Write explanations in English"` < `"## Session"` < `"## Profile instructions"`; text contains `"nobody else is on this call"`.
- "appends the solo note before the general note when there is no profile": for `profileInstructions: null`, `"## Session"` index < `GENERAL_ASK_NOTE` index.
- "the solo instruction never asks about another person": `SOLO_ASSIST_INSTRUCTION` does not contain `"other person"` and contains `"Never invent a question I did not raise."`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd packages/overlay-core && bunx vitest run src/session-store.test.ts src/core-instructions.test.ts`
Expected: FAIL (exports missing).

- [ ] **Step 3: Implement** the four exports in `session-store.ts` and the two strings plus the `sessionKind` input in `core-instructions.ts` (type-only import of `SessionKind` from `./session-store`). The strings, verbatim from the spec §3:

```ts
export const SOLO_ASSIST_INSTRUCTION = `Help me think right now. I am the only person speaking: the conversation is me
thinking aloud, rehearsing, or dictating. Find the most recent question I
asked myself or the point I was reaching for; the last three turns are the
immediate focus, earlier turns are background. Answer it directly. If I was
rehearsing or reading, give me the next line or the fix, not a review. If there
is no open question, state in one line what I am working through and give one
useful next step. Never invent a question I did not raise.`;

export const SOLO_SESSION_NOTE = `## Session
The person is alone: nobody else is on this call. Every line of the
conversation is theirs. Where these instructions mention "the other person",
read "the person"; their own words are the request.`;
```

- [ ] **Step 4: Run the tests again**

Run: `cd packages/overlay-core && bunx vitest run src/session-store.test.ts src/core-instructions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core/src/session-store.ts packages/overlay-core/src/session-store.test.ts packages/overlay-core/src/core-instructions.ts packages/overlay-core/src/core-instructions.test.ts
git commit -m "feat(overlay-core): session kind vocabulary and the solo assist prompt"
```

### Task 2: `SessionSettings.kind`, and `session:start` forces the microphone for solo

**Files:**

- Modify: `apps/desktop/src/shared/types/session.ts:28-95`
- Modify: `apps/desktop/src/shared/types/index.ts` (re-export `SESSION_KINDS`, `SessionKind`, `isSessionKind`, `sessionKindOf` from `@invisible-assistant/overlay-core/session-store`)
- Modify: `apps/desktop/src/shared/types/session.test.ts`
- Modify: `apps/desktop/src/main/ipc/session.ipc.ts:117-173`
- Modify: `apps/desktop/src/main/ipc/session.ipc.test.ts`

**Interfaces:**

- Consumes: Task 1's `SessionKind`, `isSessionKind`, `sessionKindOf`.
- Produces: `SessionSettings.kind?: SessionKind` (doc: "How the session is held (ADR-0088). Absent on sessions stored before it existed = `call`."). `isSessionSettings` accepts `kind` undefined or a valid kind, rejects anything else. `recordableSessionSettings` copies `kind` when defined. `session:start` with `sessionKindOf(rawSettings) === "solo"` records `{ ...rawSettings, audioMode: "microphone" }`.

- [ ] **Step 1: Write the failing tests**

`session.test.ts`:

- `isSessionSettings` accepts `{ …complete, kind: "solo" }` and `{ …complete }` (no kind), rejects `{ …complete, kind: "duet" }`.
- `readSessionSettings` of the existing pre-kind fixture still returns an object with no `kind` property, and `sessionKindOf(readSessionSettings(fixture))` is `"call"`.
- `recordableSessionSettings({ …complete, kind: "solo" }).kind` is `"solo"`; without kind the result has no `kind` key.

`session.ipc.test.ts` (next to "session:start creates a real session…", reuse its `DEFAULTS`):

- "session:start with kind solo records the microphone only, whatever the draft said": invoke start with `{ ...DEFAULTS, audioMode: "both", kind: "solo" }`; `session:get-current` settings `toMatchObject({ audioMode: "microphone", kind: "solo" })`.
- "session:start without a kind records none": start with `DEFAULTS`; current settings has no `kind` property.
- "session:continue keeps a solo call solo": start solo, close, continue the same id; current settings `kind` is `"solo"` and `audioMode` `"microphone"`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/shared/types/session.test.ts src/main/ipc/session.ipc.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement.** In `session.ipc.ts`, right before the `sessionManager.startSession` call (line 165): `const settings = rawSettings === undefined ? undefined : sessionKindOf(rawSettings) === "solo" ? { ...rawSettings, audioMode: "microphone" as const } : rawSettings;` and pass `recordableSessionSettings(settings)`. Add a two-line comment citing ADR-0088.

- [ ] **Step 4: Run the tests and the main type-check**

Run: `cd apps/desktop && bunx vitest run src/shared/types/session.test.ts src/main/ipc/session.ipc.test.ts && bunx tsc --noEmit -p tsconfig.node.json --composite false`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/shared/types/session.ts apps/desktop/src/shared/types/index.ts apps/desktop/src/shared/types/session.test.ts apps/desktop/src/main/ipc/session.ipc.ts apps/desktop/src/main/ipc/session.ipc.test.ts
git commit -m "feat(desktop): a session records its kind; solo starts microphone only"
```

### Task 3: `runAsk` answers the person's own words in a solo session

**Files:**

- Modify: `apps/desktop/src/main/ai/ask-session.ts:117-140` (`AskSessionDeps`), `:300-304` (`composeInstructions` call), `:340-345` (question slot)
- Modify: `apps/desktop/src/main/index.ts:701-712` (`askSessionDeps`)
- Modify: `apps/desktop/src/main/ai/ask-session.test.ts`

**Interfaces:**

- Consumes: `SOLO_ASSIST_INSTRUCTION`, `SOLO_SESSION_NOTE`, `sessionKindOf` (Task 1); `sessionManager.getCurrentSession()?.settings`.
- Produces: `AskSessionDeps.getSessionKind?: () => SessionKind` (optional; absent = `call`). `runAsk`: `const sessionKind = deps.getSessionKind?.() ?? "call"`; `composeInstructions({ …, sessionKind })`; for `assist-me`, `actionQuestion(sessionKind === "solo" ? SOLO_ASSIST_INSTRUCTION : ASSIST_ME_INSTRUCTION, request.question)`. `main/index.ts`: `getSessionKind: () => sessionKindOf(sessionManager.getCurrentSession()?.settings)`.

- [ ] **Step 1: Write the failing tests** in `ask-session.test.ts`, following the file's existing deps factory (around line 170) and whichever existing case inspects the provider's received system prompt / user content for `ASSIST_ME_INSTRUCTION` (search the file for it and mirror its mechanics):
- "assist-me in a solo session sends the solo instruction and the solo note": deps with `getSessionKind: () => "solo"`; the user content contains `SOLO_ASSIST_INSTRUCTION` and not `ASSIST_ME_INSTRUCTION`; the system prompt contains `"## Session"`.
- "assist-me in a call session is unchanged": no `getSessionKind` → `ASSIST_ME_INSTRUCTION` present, `"## Session"` absent; `getSessionKind: () => "call"` gives the same.
- "a typed ask in a solo session keeps the typed question and gets the solo note": action `ask`, question "what next?" → user content contains "what next?", system prompt contains `"## Session"`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/main/ai/ask-session.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** as in Interfaces; one comment line at the question slot citing ADR-0088 decision 4.

- [ ] **Step 4: Run the tests and the main type-check**

Run: `cd apps/desktop && bunx vitest run src/main/ai/ask-session.test.ts && bunx tsc --noEmit -p tsconfig.node.json --composite false`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/ai/ask-session.ts apps/desktop/src/main/ai/ask-session.test.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): Assist answers the person's own words in a solo session"
```

### Task 4: Home starts a solo session beside Start

**Files:**

- Modify: `packages/i18n/messages/en.json`, `es.json` (`home.startSolo`, `home.startSoloMeta`; see Global Constraints for the values)
- Modify: `apps/desktop/src/renderer/src/features/home/home-page.tsx:360-398` (`handleStart`), `:449-480` (`requestStart`, `proceed`, the visible-start handlers), `:491-500` (⌘⏎), `:667-701` (buttons)
- Modify: `apps/desktop/src/renderer/src/features/home/home.module.css` (a `.soloButton` rule beside `.continueButton`; reuse `.continueTitle` / `.continueMeta` for the inner spans)
- Modify: `apps/desktop/src/renderer/src/features/home/home-page.test.tsx`

**Interfaces:**

- Consumes: `SessionKind` from `@shared/types`.
- Produces: `handleStart(kind: SessionKind = "call")`; `requestStart(kind: SessionKind = "call")`; a `pendingKind` state (`useState<SessionKind>("call")`) set by `requestStart` before opening the visible-start dialog and read by `proceed`, reset to `"call"` with `pendingContinue` in the three dialog handlers. `start(slug, { ...draft.settings, captureDisplayId: …, ...(kind === "solo" ? { kind } : {}) })`. A secondary `Button` `data-testid="home-start-solo"` (`variant="secondary"`, `disabled={!canStart}`, `onClick={() => requestStart("solo")}`) rendered between the Continue suggestion and the primary Start, with `home.startSolo` as its title span and `home.startSoloMeta` as its meta span. The ⌘⏎ handler calls `requestStart("call")`.

- [ ] **Step 1: Write the failing tests** in `home-page.test.tsx`, mirroring "starts a session with the stored settings…" (line 471) and the visible-start cases (lines 670-740):
- "Start solo starts the selected profile with kind solo": click `home-start-solo`; `state.sessionStarts.at(-1)` `toMatchObject({ profileSlug: ACME_SLUG, settings: { kind: "solo" } })`.
- "Start (and ⌘⏎) record no kind": existing expectation stays exact (no `kind` key).
- "Start solo asks first while visible in screen share, and Cancel starts nothing": with the visible fixture, click `home-start-solo` → dialog; Cancel → `sessionStarts` empty.
- "…and Start visible starts solo": confirm → `sessionStarts.at(-1)?.settings` `toMatchObject({ kind: "solo" })`.
- "Start solo is disabled while Start is": with the blocked fixture used by the existing disabled-Start test, `home-start-solo` is disabled.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/home/home-page.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (i18n first, then the page and CSS). `cd packages/i18n && bunx vitest run` must pass after the catalog edit.

- [ ] **Step 4: Run the tests again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages apps/desktop/src/renderer/src/features/home
git commit -m "feat(desktop): Start solo on Home starts a microphone-only solo session"
```

### Task 5: The rail in a solo session

**Files:**

- Modify: `packages/i18n/messages/en.json`, `es.json` (`widget.audioChannelsSolo`: "ME" / "YO")
- Modify: `apps/desktop/src/renderer/src/features/widget/widget.tsx:744-756` (derive `solo`), `:849-862` (slim CALL `MiniMeter`), `:996-1018` (audio header and CALL `Meter`)
- Modify: `apps/desktop/src/renderer/src/features/widget/widget.test.tsx`

**Interfaces:**

- Consumes: `sessionKindOf` from `@shared/types`; `currentSession.settings`.
- Produces: `const solo = currentSession ? sessionKindOf(currentSession.settings) === "solo" : false;` The expanded audio header's mono text is `t(solo ? "widget.audioChannelsSolo" : "widget.audioChannels")`; the CALL `Meter` (expanded) and CALL `MiniMeter` (slim) render only when `!solo`. `wantsCall` is already false for a solo session (its `audioMode` is `microphone`), so the muted note's second sentence drops with no further change.

- [ ] **Step 1: Write the failing tests** in `widget.test.tsx` (seed `installFakeApi({ currentSession: { sessionId, profileSlug, settings: { ...DEFAULT_SESSION_SETTINGS-equivalent, audioMode: "microphone", kind: "solo" } } })` the way the file seeds a current session today):
- expanded solo: header reads `t.audioChannelsSolo`; `queryByText(t.call)` is null; `t.me` present.
- slim solo: no `t.call` mini meter; `t.me` present.
- expanded call (existing fixture): header reads `t.audioChannels` and the CALL meter is present (pin the unchanged path).
- expanded solo, muted: the muted note has no `t.mutedNoteCall` sentence.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/widget/widget.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (i18n first; parity test must pass).

- [ ] **Step 4: Run the tests again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages apps/desktop/src/renderer/src/features/widget
git commit -m "feat(desktop): the rail shows only the person's audio in a solo session"
```

### Task 6: "Help me" in the composer

**Files:**

- Modify: `packages/i18n/messages/en.json`, `es.json` (`ask.helpMe`, `ask.helpMeTitle`; values in Global Constraints)
- Modify: `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx:150-157`, `:376-385`, `:459-466`
- Modify: `apps/desktop/src/renderer/src/features/ask/ask-panel.test.tsx`

**Interfaces:**

- Consumes: `sessionKindOf`; `currentSession?.settings`.
- Produces: `const solo = sessionKindOf(currentSession?.settings) === "solo";` `const assistLabel = t(solo ? "ask.helpMe" : "ask.assistMe")`, `const assistTitle = t(solo ? "ask.helpMeTitle" : "ask.assistMeTitle")`; both the quick-action button (label + `aria-description`) and the primary button's empty-input label use them. The action sent stays `assist-me`.

- [ ] **Step 1: Write the failing tests** in `ask-panel.test.tsx`, seeding `currentSession: { sessionId: "s1", profileSlug: "interview", settings: { …, kind: "solo" } }`:
- "names the action Help me in a solo session": `getAllByRole("button", { name: /Help me/ })` has length 2 (quick action and primary) and none named "Assist me"; clicking the primary sends `action: "assist-me"` (assert on the fake api's recorded ask request as existing tests do).
- "keeps Assist me in a call session": existing fixture → "Assist me" present, no "Help me".

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/ask/ask-panel.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (i18n first; parity test must pass).

- [ ] **Step 4: Run the tests again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages apps/desktop/src/renderer/src/features/ask
git commit -m "feat(desktop): the composer says Help me in a solo session"
```

### Task 7: History names a solo call

**Files:**

- Modify: `packages/i18n/messages/en.json`, `es.json` (`history.soloChip`: "Solo" / "Solo")
- Modify: `apps/desktop/src/renderer/src/features/history/call-text.ts:16-43`
- Modify: `apps/desktop/src/renderer/src/features/history/unassigned-view.tsx:160-163`, `apps/desktop/src/renderer/src/features/history/thread-detail.tsx:246` (the sibling row)
- Modify: `apps/desktop/src/renderer/src/features/history/history-page.test.tsx`

**Interfaces:**

- Consumes: `sessionKindOf`; `SessionSummary.settings` (an opaque `Record<string, unknown>` on the summary).
- Produces: `useCallText` returns `{ label, meta, profile, solo: boolean }` with `solo = sessionKindOf(call.settings) === "solo"`. Both row renderers add `<span className={styles.badge} data-testid="history-solo-chip">{t("history.soloChip")}</span>` right after the `meta` span when `solo`.

- [ ] **Step 1: Write the failing tests** in `history-page.test.tsx`: seed `sessionHistory` with two calls, one with `settings: { kind: "solo" }`; expect exactly one `history-solo-chip` and that it sits in the solo call's row (`within(row)`).

- [ ] **Step 2: Run it to verify it fails**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/history/history-page.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (i18n first; parity test must pass).

- [ ] **Step 4: Run the test again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages apps/desktop/src/renderer/src/features/history
git commit -m "feat(desktop): History marks solo calls"
```

### Task 8: Docs, ADR status, spec banner, plan note

**Files:**

- Modify: `apps/documentation/src/content/docs/desktop/flow/home.mdx` (Footer — "This call uses", and Start: the "Start solo" button, what it fixes, that it asks first while visible; Starting a session step 3: `kind` frozen in `session.json`, solo forces `audioMode: "microphone"`)
- Modify: `apps/documentation/src/content/docs/desktop/flow/live-session.mdx` (a `### Solo sessions` subsection under "The rail": the audio section shows ME only with the header "ME", no CALL meter in either state, the mute card's second sentence absent, "Screenshots from" stays; Capture rules: a solo session never requests the system stream)
- Modify: `apps/documentation/src/content/docs/desktop/flow/panel.mdx` ("The composer and the Ask actions": in a solo session the quick action and the empty-input primary read "Help me"; "Source policy": the `assist-me` row's instruction is `SOLO_ASSIST_INSTRUCTION` in a solo session and the stable prefix carries a `## Session` note after the core text; everything else unchanged)
- Modify: `docs/adr/0088-solo-sessions-are-a-session-kind.md:3-4` (Status → `implemented on \`feat/desktop-solo-sessions\` (2026-10-29); not verified live.`)
- Modify: `docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md:3-5` (banner: the solo kind line → implemented on the branch, not verified live)
- Modify: `docs/execution-plan.md` (the 2026-10-29 note: "(design, not built)" → "(implemented on `feat/desktop-solo-sessions`, not verified live)")

- [ ] **Step 1: Write the doc changes** in each page's own voice, describing only what the code on this branch does; keep "Not verified live" where nobody ran the app.

- [ ] **Step 2: Format and commit**

```bash
bunx oxfmt --write apps/documentation/src/content/docs/desktop/flow/home.mdx apps/documentation/src/content/docs/desktop/flow/live-session.mdx apps/documentation/src/content/docs/desktop/flow/panel.mdx docs/adr/0088-solo-sessions-are-a-session-kind.md docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md docs/execution-plan.md
git add apps/documentation/src/content/docs/desktop/flow docs/adr/0088-solo-sessions-are-a-session-kind.md docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md docs/execution-plan.md
git commit -m "docs(desktop): describe solo sessions on Home, the rail and the panel"
```

### Task 9: Whole-branch verification

- [ ] **Step 1:** `bun run lint && bunx oxfmt --check .` → exit 0.
- [ ] **Step 2:** `bun run verify:desktop > /tmp/verify-desktop-solo.log 2>&1; echo "exit: $?"; tail -20 /tmp/verify-desktop-solo.log` → exit 0.
- [ ] **Step 3:** `cd packages/overlay-core && bunx vitest run && bunx tsc --noEmit` → exit 0.

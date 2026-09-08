# Ask About The Call Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shortcut answers the question you were just asked, and the Answers tab lists what came back.

**Architecture:** The shortcut fires in main, which relays it to the panel window; the panel runs the existing Ask pipeline with no typed question. Main substitutes a fixed instruction while assembling the payload it already assembles. One ask pipeline, one place prompts are written.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest (`main` node / `renderer` jsdom), bun/Turborepo, oxlint `--deny-warnings`, oxfmt.

**Spec:** `docs/superpowers/specs/2026-09-07-ask-about-the-call-design.md`

## Global Constraints

- Clean-room policy (ADR-0002): never open, list, grep or search `cheating-daddy-cris/src`, `test/` or `tools/`.
- The renderer never touches Node. Every main↔renderer call crosses `IPC_CHANNELS` + `DesktopApi` + the preload.
- `packages/overlay-core` keeps zero Electron imports.
- **The renderer never composes a prompt.** The instruction lives in main, beside the rest of the payload assembly.
- **A global shortcut never moves focus.** The panel is shown if hidden, without focus.
- Every artifact — code, comments, test names, i18n keys, commit messages, PR text — is English. The instruction sent to the model is English too, and is **not** a catalog string.
- No measured claim before something measures it. No test asserts what the model replies.
- Commits end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

## The instruction, verbatim

> Answer the most recent question directed at me in this conversation, using my material. If nobody has asked me anything, say so in one line rather than inventing a question.

Both sentences ship. The second is what stops a fabricated question being answered confidently, which reads exactly like a real answer and is worse than nothing.

## File structure (locked decisions)

- `src/shared/types/ask.ts` — `AskRequest.question` widens to `string | null`. `null` means "about the call".
- `src/main/ai/ask-session.ts` — substitutes the instruction when `question` is `null`. The only place it exists.
- `src/main/ipc/ask.ipc.ts` — validates the widened field; gains the relay broadcast.
- `src/renderer/src/features/panel/answers-tab.tsx` (new) — the tab.

---

# Block 1 — Ask about the call (PR `feat/ask-about-the-call`)

### Task 1: The contract and the shortcut

**Files:**

- Modify: `apps/desktop/src/shared/types/ask.ts`, `shortcuts.ts`, `shortcuts.test.ts`, `apps/desktop/src/shared/types/ipc.ts`, `electron-api.ts`, `apps/desktop/src/preload/index.ts`, `packages/i18n/messages/en.json`, `es.json`

**Interfaces:**

```ts
/** `null` when nobody typed one: main supplies the instruction. */
question: string | null;

// SHORTCUT_ACTIONS gains:
"askAboutTheCall"   // macAccelerator "CommandOrControl+Shift+A", otherAccelerator the same

// DesktopApi.ask gains:
onAskAboutTheCall(listener: () => void): () => void;
```

- [ ] **Step 1: Write the failing tests** — in `shortcuts.test.ts`: `SHORTCUT_ACTIONS` contains `askAboutTheCall`; its definition carries `CommandOrControl+Shift+A` on both platforms and the label/description keys. **The existing collision guard must stay green** — it is what proves `⌘⇧A` is actually free rather than assumed.

- [ ] **Step 2: Run** `cd apps/desktop && bunx vitest run src/shared/types --project main` → FAIL.

- [ ] **Step 3: Implement.** Widen `question`. Add the action, its definition, and i18n `shortcuts.askAboutTheCall.label` "Answer what I was just asked"/"Responder lo que me acaban de preguntar" and `.description` "Answers the last question asked of you in the call, from your material."/"Responde la última pregunta que te hicieron en la llamada, con tu material." Add `IPC_CHANNELS.askAboutTheCall`, the `DesktopApi` listener and its preload binding. `check-types` will list every place a `question` was assumed non-null; fix each honestly.

- [ ] **Step 4: Run** `bun run verify` → PASS.

- [ ] **Step 5: Commit** `feat(desktop): the contract for an ask with no typed question`.

---

### Task 2: main — the instruction, and the relay

**Files:**

- Modify: `apps/desktop/src/main/ai/ask-session.ts`, its test, `apps/desktop/src/main/ipc/ask.ipc.ts`, its test, `apps/desktop/src/main/index.ts`

**Interfaces:**

```ts
/** Exported so its own test can assert it verbatim rather than retyping it. */
export const ASK_ABOUT_THE_CALL_INSTRUCTION: string;
// AskIpc gains:
broadcastAskAboutTheCall(): void;
```

- [ ] **Step 1: Write the failing tests**

```ts
it("sends the instruction verbatim when no question was typed", async () => {
  const request = await runAskAndCaptureProviderRequest({ question: null });
  expect(request.messages.at(-1)).toContain(ASK_ABOUT_THE_CALL_INSTRUCTION);
});

it("passes a typed question through untouched", async () => {
  const request = await runAskAndCaptureProviderRequest({ question: "what did we quote?" });
  expect(request.messages.at(-1)).toContain("what did we quote?");
  expect(request.messages.at(-1)).not.toContain(ASK_ABOUT_THE_CALL_INSTRUCTION);
});

// The defect this guards: a no-text ask is entirely about speech that may still
// be in the queue, so skipping the barrier answers a question the app has not
// finished hearing.
it("waits on the same barrier for a no-text ask as for a typed one", async () => {
  const prepare = vi.fn().mockResolvedValue({ pending: 0 });
  await runAsk({ question: null, cutoff: CUTOFF, prepareContext: { prepare, awaitDecision } });
  expect(prepare).toHaveBeenCalledWith(CUTOFF, expect.anything());
});

it("surfaces the pending-speech decision for a no-text ask too", async () => { /* pending > 0 */ });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** In `ask-session.ts`, `volatile.question` becomes `request.question ?? ASK_ABOUT_THE_CALL_INSTRUCTION`. **Nothing else changes** — the barrier already runs on `cutoff && prepareContext`, which a no-text ask satisfies identically, and the tests above exist to prove nobody special-cases it later. `ask.ipc.ts` validates `question` as `string | null` and gains `broadcastAskAboutTheCall()`, sending to the panel window the way `session-window.ipc.ts` sends to its own. In `index.ts`, the `askAboutTheCall` handler calls it, guarded on `router.isSessionActive()`.

- [ ] **Step 4: Run** `bun run verify` → PASS.

- [ ] **Step 5: Commit** `feat(desktop): an ask with no question carries its own instruction`.

---

### Task 3: renderer — the shortcut runs the ask

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/ask/use-ask.ts`, its test, `apps/desktop/src/renderer/src/features/panel/panel.tsx`, its test, `apps/desktop/src/renderer/src/test/fake-api.ts`

- [ ] **Step 1: Write the failing tests** — `use-ask.test.ts`: `ask(slug, null)` submits with `question: null` and a brokered cutoff, and does not refuse the way an empty string does. `panel.test.tsx`: the `onAskAboutTheCall` broadcast runs an ask with no question against the current profile; it is ignored while an ask is already streaming, so holding the shortcut cannot queue five of them; and **the panel does not take focus** when it fires.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** `useAsk`'s `ask` accepts `string | null`; only an empty _string_ is still refused, since that is a person pressing Ask with nothing typed. `Panel` subscribes to `onAskAboutTheCall` and calls `ask(effectiveSlug, null)`, ignoring it while `isAsking`. Do not touch the composer's focus.

- [ ] **Step 4: Run** `bun run verify` → PASS. Then build, start a session, press `⌘⇧A` with the call talking, and report what appeared and whether focus moved.

- [ ] **Step 5: Commit** `feat(desktop): the shortcut asks about the call`.

---

### Task 4: The Answers tab

**Files:**

- Create: `apps/desktop/src/renderer/src/features/panel/answers-tab.tsx`, `answers-tab.module.css`, `answers-tab.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/panel/panel.tsx`, `packages/i18n/messages/en.json`, `es.json`

i18n `panel` additions (EN / ES): `answersEmpty` "Nothing asked yet."/"Todavía no has preguntado nada.", `aboutTheCall` "About the call"/"Sobre la llamada".

- [ ] **Step 1: Write the failing tests** — `answers-tab.test.tsx`: lists the session's `ask` events in order, each showing what was asked and what came back; a no-text ask is labelled `panel.aboutTheCall` rather than showing the instruction, **which is the point** — the person never typed it and should never read it; with no asks it shows `panel.answersEmpty` and not `panel.comingSoon`.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** `AnswersTab({ events })` filters `kind === "ask"`. `Panel` renders it for the `answers` tab instead of the placeholder. Checklist keeps its placeholder.

- [ ] **Step 4: Run** `bun run verify` → PASS. Build and look: ask something typed, ask with the shortcut, open Answers, report what each row reads.

- [ ] **Step 5: Commit** `feat(desktop): the Answers tab lists what you asked and what came back`.

---

### Task 5: Records

**Files:**

- Modify: `docs/progress.md`, `docs/execution-plan.md`, the spec, this plan's checkboxes

- [ ] **Step 1: Run** `bun run verify` and every e2e suite → report real numbers; a skip is a skip.
- [ ] **Step 2: Write the entry** in the existing entries' shape: what the shortcut does, why the instruction lives in main and why its second sentence matters, why main relays rather than originating the ask, that the barrier is shared rather than duplicated, what the Answers tab shows, every gate, and what was not verified — including that no test asserts what the model replies, because that is not a testable claim.
- [ ] **Step 3: Commit** `docs: ask about the call — progress entry, spec marked implemented`.

**Block ends:** push, open the PR, detach the worktree.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** The instruction and its verbatim text → Task 2. The shared barrier, with the test that stops a later special case → Task 2. The shortcut, its default and the no-session no-op → Tasks 1 and 2. Focus → Task 3's test. The Answers tab, including a no-text ask reading as "About the call" → Task 4. Not-in-scope items are named in the spec and restated in Task 5's entry.

**Type consistency.** `question: string | null` (Task 1) is consumed by `ask-session.ts` (Task 2), `ask.ipc.ts` (Task 2) and `useAsk` (Task 3). `ASK_ABOUT_THE_CALL_INSTRUCTION` (Task 2) is asserted by Task 2's own tests and read by nothing in the renderer — deliberately, since the renderer never composes prompts.

**One risk worth naming.** Widening `question` to `string | null` touches every existing caller. Task 1's `check-types` pass is what finds them; a task that casts instead of fixing them would compile and lie.

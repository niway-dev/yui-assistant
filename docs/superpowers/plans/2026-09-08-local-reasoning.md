# Local Reasoning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `reasoningMode: "local-llama"` runs a real local model, and a confidential profile becomes usable.

**Scope of this block: the wiring only.** Every catalog entry ships marked unverified, and the app refuses to run one until its numbers are measured. Measuring them is Task 7, deliberately left for a separate pass.

**Architecture:** `llama-server` owned the way `whisper-process.ts` owns its child. A local `ProviderPort` behind the seam the ask pipeline already talks to, so nothing above it changes. A catalog and a Settings control in the shape of the transcription ones.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest (`main` node / `renderer` jsdom), bun/Turborepo, oxlint `--deny-warnings`, oxfmt.

**Spec:** `docs/superpowers/specs/2026-09-08-local-reasoning-design.md`

## Task status

Maintained by the controller as the block runs. `needs review` means the work is committed and a reviewer has not yet cleared it.

| Task | What                                            | Status                           |
| ---- | ----------------------------------------------- | -------------------------------- |
| 1    | The catalog, shared shape, unverified entries   | done                             |
| 2    | `llama-server` lifecycle                        | done                             |
| 3    | The local `ProviderPort`, and the image refusal | done                             |
| 4    | `localReasoningAvailable` answers for real      | done                             |
| 5    | The Language model control                      | needs review                     |
| 6    | Records                                         | not started                      |
| 7    | **Measure the catalog**                         | **deferred — not in this block** |

## Global Constraints

- Clean-room policy (ADR-0002): never open, list, grep or search `cheating-daddy-cris/src`, `test/` or `tools/`. A screenshot the owner shared of that app is not a licence to read it.
- The renderer never touches Node. Every main↔renderer call crosses `IPC_CHANNELS` + `DesktopApi` + the preload.
- `packages/overlay-core` keeps zero Electron imports.
- **`confidential-policy.ts` does not change.** Its own comment says this plan only has to change what it passes in.
- **Nothing above `ProviderPort` changes** — not the payload assembly, not the cutoff, not the barrier, not the streaming. Editing `ask-session.ts`'s payload is a sign of a wrong turn.
- **No number in the catalog is copied from a model card.** Unverified entries carry no size or digest at all rather than a plausible-looking one.
- Every window stays invisible to screen capture.
- Everything is English: code, comments, test names, i18n keys, commits, PR text.
- No measured claim before something measures it. **No test asserts what a model replies.**
- Commits end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

---

# Block 1 — The wiring (PR `feat/local-reasoning`)

### Task 1: The catalog, and what "not yet measured" means

**Files:**

- Create: `apps/desktop/src/shared/models/llm-catalog.json`, `llm-catalog.ts`, `llm-catalog.test.ts`
- Modify: `apps/desktop/src/shared/models/catalog.ts` (extract the shared entry shape), `whisper-catalog.json` (gains `verified: true`), `apps/desktop/src/shared/types/index.ts`

**Interfaces:**

```ts
/** Shared by both catalogs. A `verified: false` entry has no `bytes` and no `sha256` at all. */
export type ModelEntry =
  | {
      id: string; file: string; languages: string[]; runtime: string; license: string;
      /** What the entry can be given. Text-only entries refuse an image rather than dropping it. */
      accepts: readonly ("text" | "image")[];
      verified: true; bytes: number; sha256: string;
    }
  | {
      id: string; file: string; languages: string[]; runtime: string; license: string;
      accepts: readonly ("text" | "image")[];
      /** Its size and digest have not been measured yet, so nothing may download or run it. */
      verified: false;
    };

export function llmCatalogEntry(id: string): ModelEntry | null;
export function isRunnable(entry: ModelEntry): entry is Extract<ModelEntry, { verified: true }>;
```

- [ ] **Step 1: Write the failing tests**

```ts
it("ships entries that are honest about not being measured yet", () => {
  for (const entry of LLM_CATALOG.models) {
    expect(entry.accepts).toContain("text");
    if (!entry.verified) {
      // The point of the flag: an unmeasured entry carries no number at all,
      // rather than a plausible one nobody checked.
      expect(entry).not.toHaveProperty("bytes");
      expect(entry).not.toHaveProperty("sha256");
    }
  }
});

it("refuses to call an unverified entry runnable", () => {
  const pending = LLM_CATALOG.models.find((m) => !m.verified);
  expect(pending, "this test is pointless once every entry is measured").toBeDefined();
  expect(isRunnable(pending!)).toBe(false);
});

it("keeps every Whisper entry verified — those numbers were measured", () => {
  for (const entry of WHISPER_CATALOG.models) expect(isRunnable(entry)).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Two entries, both `verified: false`, both `accepts: ["text"]`: a small and a larger instruction-tuned GGUF, chosen by the implementer and named in its report with why. Give each its `id`, `file`, `languages`, `runtime` (the `llama.cpp` tag) and `license` — everything except the two numbers nobody has measured. Extract the shared shape from `catalog.ts` without changing the Whisper catalog's behaviour; its entries gain `verified: true` and `accepts: ["text"]`.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(desktop): a language-model catalog that admits what it has not measured`.

---

### Task 2: `llama-server`'s lifecycle

**Files:**

- Create: `apps/desktop/src/main/reasoning/llama-process.ts`, `llama-process.test.ts`
- Modify: `apps/desktop/src/main/transcription/runtime-locator.ts` (share the layout helpers)

**Interfaces:**

```ts
export interface LlamaServerHandle {
  pid: number; port: number; baseUrl: string;
  exited: Promise<void>;
  stop(): Promise<void>;
}
export function startLlamaServer(options: StartLlamaServerOptions): Promise<LlamaServerHandle>;
```

- [ ] **Step 1: Write the failing tests** — the same bar `whisper-process.test.ts` sets, and read that file first: an ephemeral port rather than a fixed one; readiness polled against the server's own health endpoint before anything is submitted, with **every probe's response body released** (an unread body is what caused a real `ERR_INVALID_STATE` in CI once, and the fix is in `whisper-process.ts` to copy); a stop that actually reaps the child; and orphan cleanup that checks identity before killing anything.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, mirroring `whisper-process.ts`. Where the two genuinely share logic, extract it rather than copying — but do not force a shared abstraction over two things that merely look alike.
- [ ] **Step 4: Run** `bun run verify` → PASS. **Step 5: Commit** `feat(desktop): llama-server's process lifecycle`.

---

### Task 3: The local provider, and the image refusal

**Files:**

- Create: `apps/desktop/src/main/reasoning/local-provider.ts`, `local-provider.test.ts`
- Modify: `apps/desktop/src/main/ai/reasoning-provider.ts`

**Interfaces:**

```ts
/** A `ProviderPort` over llama-server's OpenAI-compatible endpoint. */
export function createLocalProvider(baseUrl: string, fetchImpl?: typeof fetch): ProviderPort;
```

- [ ] **Step 1: Write the failing tests**, against a local `node:http` server — never a live model:

```ts
it("streams an answer as provider events", async () => { /* SSE chunks -> text-delta, done */ });
it("reports a transport failure as an error event rather than throwing", async () => {});
it("stops on abort", async () => {});

// The decision this plan exists to get right.
it("refuses an ask carrying an image, and never answers without it", async () => {
  const events = await drain(provider.sendToProvider(requestWithImage));
  expect(events.at(-1)).toMatchObject({ type: "error" });
  expect(String((events.at(-1) as { message: string }).message)).toMatch(/image/i);
  // The failure this guards: answering anyway, having quietly dropped what it was shown.
  expect(events.some((e) => e.type === "text-delta")).toBe(false);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** The refusal is driven by the catalog entry's `accepts`, not by a hardcoded model name — that is what makes a vision entry later a data change. `reasoning-provider.ts` returns this port when the resolved mode is `local-llama`.
- [ ] **Step 4: Run** `bun run verify` → PASS. **Step 5: Commit** `feat(desktop): a local ProviderPort, which refuses images rather than ignoring them`.

---

### Task 4: `localReasoningAvailable` answers for real

**Files:**

- Modify: `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/ai/reasoning-provider.ts`, its test

- [ ] **Step 1: Write the failing tests** — availability is true only when the selected entry is runnable (verified **and** on disk) and the runtime binary is present; false otherwise. Then, through the existing policy: a confidential profile is allowed when it is true and **refused with the existing wording** when it is false. `confidential-policy.ts` gains no test, because it gains no behaviour.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Replace `localReasoningAvailable: false` in `index.ts` with the real computation. Nothing else in that call changes.
- [ ] **Step 4: Run** `bun run verify` → PASS. **Step 5: Commit** `feat(desktop): local reasoning reports whether it can actually run`.

---

### Task 5: The Language model control

**Files:**

- Create: `apps/desktop/src/renderer/src/features/settings/language-model-section.tsx`, its CSS and test
- Modify: `settings-page.tsx`, `packages/i18n/messages/en.json`, `es.json`

- [ ] **Step 1: Write the failing tests** — the section lists each catalog entry with its language scope; a **verified** entry offers Download or Delete like the transcription control; an **unverified** entry is drawn and disabled, saying its size has not been verified yet, and offers no Download. `local-llama` is no longer disabled in the reasoning-mode control. Everything is disabled during a session, with a reason. And the rule that outlives the task: the section never calls a model better, faster or recommended — assert a real entry rendered first, then assert the words are absent.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** by following `model-section.tsx` rather than inventing a second shape; extract what the two genuinely share.
- [ ] **Step 4: Run** `bun run verify` → PASS, then build and look. Report what each row reads.
- [ ] **Step 5: Commit** `feat(desktop): the language model control`.

---

### Task 6: Records

**Files:** `docs/progress.md`, `docs/execution-plan.md`, the spec, this plan

- [ ] **Step 1: Run** `bun run verify` and every e2e suite → real numbers; a skip is a skip.
- [ ] **Step 2: Write the entry** — what runs, what does not yet (no entry is measured, so nothing can actually be downloaded or run), why the binary is still Stage 2, why images refuse, and what the confidential promise means now.
- [ ] **Step 3: Commit** `docs: local reasoning — progress entry`.

**Block ends:** push, open the PR, detach the worktree.

---

## Also outside this block: nothing here starts the server

Task 2 builds `llama-server`'s process lifecycle and Task 3 builds a `ProviderPort`
over it, but **no task in this plan calls `startLlamaServer` from the running app.**
That is deliberate, not an oversight: the catalog ships unverified until Task 7, so
no model can be on disk and there would be nothing to start. `index.ts` therefore
passes `null` for the local base URL, and `localReasoningAvailable` correctly answers
`false` in a shipped build.

Stated here so nobody later reads "local reasoning is wired" as "local reasoning
runs". Spawning the child inside a session, and tearing it down with the session,
belongs to the block that follows Task 7.

---

## Task 7 — Measure the catalog (deferred, not in this block)

**Status: not started, and deliberately outside Block 1.**

Nothing in the catalog can be downloaded or run until this happens. For each entry: fetch the file once from its pinned revision, hash it, record the exact byte count and digest, flip `verified` to `true`, and say in the record how each number was obtained and on what date. Then the "unverified" path in the control becomes unreachable for shipped entries — and the test that asserts an unverified entry is not runnable will need a fixture rather than a real one, which is the signal that this task is done.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** Lifecycle → Task 2. The port and the image refusal → Task 3. Catalog → Task 1, with the measurement honestly deferred to Task 7. `localReasoningAvailable` → Task 4. The control and un-disabling `local-llama` → Task 5. The confidential promise → Task 4's tests, through the untouched policy. Binary distribution is out of scope in both documents.

**Type consistency.** `ModelEntry` (Task 1) is consumed by the provider's `accepts` check (Task 3), the availability computation (Task 4) and the control (Task 5). `LlamaServerHandle` (Task 2) is consumed by Task 4's availability and by whatever starts the server.

**The risk worth naming.** Two runtimes that look alike invite a premature shared abstraction. The plan says to extract only what is genuinely shared; a wrapper that fits both by accident will fit neither when one of them changes.

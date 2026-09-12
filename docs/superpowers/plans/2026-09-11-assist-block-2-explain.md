# Assist Block 2 — Explain solution from the original evidence

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A completed answer gets an "Explain solution" button that generates only the additional explanation, from the exact prompt and evidence the original answer used, and stores it as a parent-linked `explanation` event.

**Architecture:** `runAsk` writes an immutable evidence snapshot (`evidence/<askId>.json` in the session folder) before appending the `ask` event. An `explain` action re-sends that snapshot as a three-message conversation (original user turn, the answer as the assistant turn, the explain instruction) and appends an `explanation` event. The thread projection folds the explanation under its parent row.

**Tech Stack:** as block 1.

**Spec:** `docs/superpowers/specs/2026-09-11-assist-and-prompt-redesign-design.md` sections 5.2, 6.

**Depends on:** block 1 merged (`AskAction`, `AskEvent.askId`, `composeInstructions`, `EXPLAIN_INSTRUCTION`).

## Global Constraints

Same as block 1. Additionally: the original `ask` event is never modified; an explanation is a new event.

---

### Task 1: `ExplanationEvent` in overlay-core (type, validator, projection, transcript)

**Files:**

- Modify: `packages/overlay-core/src/session-context.ts`
- Modify: `packages/overlay-core/src/event-log.ts`, `event-log.test.ts`
- Modify: `packages/overlay-core/src/thread-view.ts`, `thread-view.test.ts`
- Modify: `packages/overlay-core/src/transcript-md.ts`, `transcript-md.test.ts`

**Interfaces:**

- Produces:

  ```ts
  export interface ExplanationEvent extends BaseSessionEvent { kind: "explanation"; explanationId: string; parentAskId: string; text: string; modelId: string; }
  export function isExplanationEvent(event: SessionEvent): event is ExplanationEvent;
  // AskThreadRow: + explanation?: { text: string; t: number }
  ```

- [ ] **Step 1: Write the failing tests**

`event-log.test.ts`:

```ts
it("accepts a well-formed explanation event and rejects a malformed one", () => {
  expect(isValidSessionEvent({ kind: "explanation", t: 1, explanationId: "e1", parentAskId: "a1", text: "why", modelId: "m" })).toBe(true);
  expect(isValidSessionEvent({ kind: "explanation", t: 1, parentAskId: "a1", text: "why" })).toBe(false);
});
```

`thread-view.test.ts`:

```ts
it("folds an explanation under its parent ask row and drops an orphan", () => {
  const rows = projectThread([
    { kind: "ask", t: 1, question: "q", answer: "a", askId: "a1" },
    { kind: "explanation", t: 2, explanationId: "e1", parentAskId: "a1", text: "because", modelId: "m" },
    { kind: "explanation", t: 3, explanationId: "e2", parentAskId: "missing", text: "orphan", modelId: "m" },
  ]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "ask", askId: "a1", explanation: { text: "because", t: 2 } });
});
```

`transcript-md.test.ts`:

```ts
it("renders an explanation under its ask", () => {
  const md = renderTranscriptMarkdown(info, [
    { kind: "ask", t: 1, question: "q", answer: "a", askId: "a1" },
    { kind: "explanation", t: 2, explanationId: "e1", parentAskId: "a1", text: "because", modelId: "m" },
  ]);
  expect(md).toContain("**A**: a");
  expect(md).toContain("> Explanation: because");
});
```

(`info` = the `TranscriptSessionInfo` fixture the file already uses.)

- [ ] **Step 2: Run to verify failure** — `bun run --cwd packages/overlay-core test -- event-log thread-view transcript-md` → FAIL.

- [ ] **Step 3: Implement**

`session-context.ts`:

```ts
/** The on-demand explanation of one completed ask (spec 2026-09-11 §5.2). A separate event: the parent ask is never rewritten. */
export interface ExplanationEvent extends BaseSessionEvent {
  kind: "explanation";
  explanationId: string;
  parentAskId: string;
  text: string;
  modelId: string;
}
export type SessionEvent = SpeechEvent | ScreenEvent | AskEvent | ChecklistEvent | ExplanationEvent;
export function isExplanationEvent(event: SessionEvent): event is ExplanationEvent { return event.kind === "explanation"; }
```

`event-log.ts`: add `"explanation"` to `VALID_KINDS` and a case:

```ts
    case "explanation":
      return typeof record.explanationId === "string" && typeof record.parentAskId === "string" && typeof record.text === "string" && typeof record.modelId === "string";
```

`thread-view.ts`: `AskThreadRow` gains `explanation?: { text: string; t: number }`. In `projectThread`, add a case:

```ts
      case "explanation": {
        const parentIndex = rows.findIndex((row) => row.kind === "ask" && row.askId === event.parentAskId);
        if (parentIndex === -1) break; // an orphan explanation has no row to live under
        const parent = rows[parentIndex] as AskThreadRow;
        rows[parentIndex] = { ...parent, explanation: { text: event.text, t: event.t } };
        break;
      }
```

Since events are sorted by `t` and a parent always precedes its explanation, `findIndex` is sufficient.

`transcript-md.ts`, before the `lines.push("")` that closes each event:

```ts
    } else if (isExplanationEvent(event)) {
      lines.push(`> Explanation: ${event.text}`);
    }
```

Update any exhaustive `switch` on `event.kind` elsewhere in overlay-core or the app that now fails `tsc` (`bun run check-types` lists them; add a no-op case rather than widening types).

- [ ] **Step 4: Run to verify pass** — `bun run --cwd packages/overlay-core test` → PASS; `bun run build --filter='@invisible-assistant/*' && bun run check-types` → 0.

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core/src apps/desktop/src
git commit -m "feat(overlay-core): explanation events folded under their parent ask"
```

---

### Task 2: Evidence store and snapshot writing in `runAsk`

**Files:**

- Create: `apps/desktop/src/main/ai/evidence-store.ts`, `evidence-store.test.ts`
- Modify: `apps/desktop/src/main/ai/ask-session.ts`, `ask-session.test.ts`
- Modify: `apps/desktop/src/main/session/session-manager.ts` (add `getSessionDir()`)
- Modify: `apps/desktop/src/main/index.ts` (pass `getSessionDir`)

**Interfaces:**

- Produces:

  ```ts
  export interface AskEvidenceSnapshot { version: 1; askId: string; action: AskAction; modelId: string; systemPrompt: string; volatileSuffix: string; imageRef: string | null; toolResults: { toolName: string; input: unknown; output: unknown }[]; locale: string; }
  export const EVIDENCE_DIR_NAME = "evidence";
  export function evidenceRefFor(askId: string): string;            // `evidence/${askId}.json`
  export async function writeEvidence(sessionDir: string, snapshot: AskEvidenceSnapshot): Promise<void>; // tmp + rename
  export async function readEvidence(sessionDir: string, askId: string): Promise<AskEvidenceSnapshot | null>;
  // AskSessionDeps: + getSessionDir: () => string | null
  // SessionManager: + getSessionDir(): string | null
  ```

- [ ] **Step 1: Write the failing tests**

`evidence-store.test.ts`:

```ts
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evidenceRefFor, readEvidence, writeEvidence, type AskEvidenceSnapshot } from "./evidence-store";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "evidence-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const snapshot: AskEvidenceSnapshot = {
  version: 1, askId: "a1", action: "analyze-screen", modelId: "m", systemPrompt: "sys", volatileSuffix: "vol",
  imageRef: "screenshots/x.png", toolResults: [], locale: "en",
};

describe("evidence store", () => {
  it("writes under evidence/<askId>.json and reads it back byte-identical", async () => {
    await writeEvidence(dir, snapshot);
    expect(evidenceRefFor("a1")).toBe("evidence/a1.json");
    expect(JSON.parse(await readFile(join(dir, "evidence", "a1.json"), "utf8"))).toEqual(snapshot);
    expect(await readEvidence(dir, "a1")).toEqual(snapshot);
  });
  it("returns null for a missing or malformed snapshot", async () => {
    expect(await readEvidence(dir, "nope")).toBeNull();
    await writeEvidence(dir, snapshot);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, "evidence", "a1.json"), "{not json", "utf8");
    expect(await readEvidence(dir, "a1")).toBeNull();
  });
  it("rejects an askId that is not a plain token", async () => {
    await expect(readEvidence(dir, "../escape")).resolves.toBeNull();
  });
});
```

`ask-session.test.ts`: every deps literal gains `getSessionDir: () => profilesRoot` (any temp dir works), and add:

```ts
it("writes the evidence snapshot before appending the ask event, and records evidenceRef", async () => {
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
  const port = fakePort([
    { type: "tool-result", toolCallId: "c1", toolName: "searchProfileNotes", output: { matches: [] } },
    { type: "done", text: "answer", finishReason: "stop" },
  ]);
  await drain(runAsk(
    { profileSlug: profile.slug, action: "assist-me", question: null },
    { profilesRoot, eventLog, resolveProvider: fakeAskProviderResolver(async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" })), readScreenshotAsDataUrl: vi.fn(), getLocale: () => "en", getSessionDir: () => sessionDir },
    ASK_ID, unaborted(),
  ));
  const snapshot = await readEvidence(sessionDir, ASK_ID);
  expect(snapshot).toMatchObject({ askId: ASK_ID, action: "assist-me", modelId: "m", imageRef: null, locale: "en" });
  expect(snapshot!.systemPrompt).toContain("## Profile instructions");
  expect(snapshot!.toolResults).toEqual([{ toolName: "searchProfileNotes", input: undefined, output: { matches: [] } }]);
  expect(eventLog.append).toHaveBeenCalledWith(expect.objectContaining({ evidenceRef: "evidence/ask-1.json" }));
});

it("completes without evidenceRef when the snapshot cannot be written", async () => {
  // getSessionDir returns a path inside a regular file, so mkdir fails.
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  const blocker = join(profilesRoot, "blocker");
  await writeFile(blocker, "x");
  await drain(runAsk(
    { profileSlug: profile.slug, question: "q", mode: "general" },
    { profilesRoot, eventLog, resolveProvider: fakeAskProviderResolver(async () => ({ ok: true, port: fakePort([{ type: "done", text: "a", finishReason: "stop" }]), modelId: "m", reasoningMode: "gemini" })), readScreenshotAsDataUrl: vi.fn(), getLocale: () => "en", getSessionDir: () => join(blocker, "inner") },
    ASK_ID, unaborted(),
  ));
  const appended = eventLog.append.mock.calls[0]![0] as { evidenceRef?: string };
  expect(appended.evidenceRef).toBeUndefined();
});
```

(`writeFile` from `node:fs/promises`; the tool-call `input` is taken from the matching `tool-call` event when present, else `undefined`.)

- [ ] **Step 2: Run to verify failure** — `bun run --cwd apps/desktop test -- evidence-store ask-session` → FAIL.

- [ ] **Step 3: Implement**

`evidence-store.ts`:

```ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AskAction } from "@shared/types/ask";

export interface AskEvidenceSnapshot {
  version: 1;
  askId: string;
  action: AskAction;
  modelId: string;
  systemPrompt: string;
  volatileSuffix: string;
  imageRef: string | null;
  toolResults: { toolName: string; input: unknown; output: unknown }[];
  locale: string;
}

export const EVIDENCE_DIR_NAME = "evidence";
const ASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function evidenceRefFor(askId: string): string {
  return `${EVIDENCE_DIR_NAME}/${askId}.json`;
}

export async function writeEvidence(sessionDir: string, snapshot: AskEvidenceSnapshot): Promise<void> {
  if (!ASK_ID_PATTERN.test(snapshot.askId)) throw new Error(`evidence-store: invalid askId ${snapshot.askId}`);
  const dir = join(sessionDir, EVIDENCE_DIR_NAME);
  await mkdir(dir, { recursive: true });
  const finalPath = join(dir, `${snapshot.askId}.json`);
  const tmpPath = `${finalPath}.tmp`;
  await writeFile(tmpPath, JSON.stringify(snapshot), "utf8");
  await rename(tmpPath, finalPath);
}

export async function readEvidence(sessionDir: string, askId: string): Promise<AskEvidenceSnapshot | null> {
  if (!ASK_ID_PATTERN.test(askId)) return null;
  try {
    const raw = await readFile(join(sessionDir, EVIDENCE_DIR_NAME, `${askId}.json`), "utf8");
    const parsed = JSON.parse(raw) as Partial<AskEvidenceSnapshot>;
    if (parsed.version !== 1 || typeof parsed.systemPrompt !== "string" || typeof parsed.volatileSuffix !== "string") return null;
    return parsed as AskEvidenceSnapshot;
  } catch {
    return null;
  }
}
```

`session-manager.ts`: add

```ts
  /** The current session's folder, or `null` with no session — the same shape as `getScreenshotsRoot()`. */
  getSessionDir(): string | null {
    return this.current ? sessionDir(this.deps.sessionsRoot, this.current.sessionId) : null;
  }
```

(`sessionDir` is already imported there for `getScreenshotsRoot`.)

`index.ts`: `askSessionDeps` gains `getSessionDir: () => sessionManager.getSessionDir()`.

`ask-session.ts`:

- `AskSessionDeps` gains `getSessionDir: () => string | null;`.
- Track tool calls while streaming:
  ```ts
  const toolInputs = new Map<string, unknown>();
  const toolResults: AskEvidenceSnapshot["toolResults"] = [];
  for await (const event of result.port.sendToProvider(providerRequest)) {
    yield event;
    if (event.type === "tool-call") toolInputs.set(event.toolCallId, event.input);
    if (event.type === "tool-result") toolResults.push({ toolName: event.toolName, input: toolInputs.get(event.toolCallId), output: event.output });
    if (event.type === "done") finalText = event.text;
    if (event.type === "error") sawError = true;
  }
  ```
- Before the append, inside the success branch:

  ```ts
    let evidenceRef: string | undefined;
    const sessionDir = deps.getSessionDir();
    if (sessionDir) {
      try {
        await writeEvidence(sessionDir, { version: 1, askId, action, modelId: result.modelId, systemPrompt: assembled.stablePrefix, volatileSuffix: assembled.volatileSuffix, imageRef, toolResults, locale: deps.getLocale() });
        evidenceRef = evidenceRefFor(askId);
      } catch (error) {
        console.warn(`ask-session: evidence snapshot for ${askId} not written: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  ```

  and `...(evidenceRef ? { evidenceRef } : {})` in the appended event.

- [ ] **Step 4: Run to verify pass** — `bun run --cwd apps/desktop test -- evidence-store ask-session session-manager` → PASS; `bun run check-types` → 0.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main
git commit -m "feat(desktop): every completed ask stores its evidence snapshot"
```

---

### Task 3: The `explain` action in `runAsk`

**Files:**

- Modify: `apps/desktop/src/main/ai/ask-session.ts`, `ask-session.test.ts`

**Interfaces:**

- Consumes: `readEvidence`, `EXPLAIN_INSTRUCTION`, `isAskEvent`, `ExplanationEvent`.
- Produces: `runAsk` handles `action: "explain"`; the stream events are the same `AskStreamEvent` union; on `done` it appends an `explanation` event.

- [ ] **Step 1: Write the failing tests** (replace the block-1 "explain is refused in this block" test)

```ts
describe("runAsk explain", () => {
  async function seededParent(sessionDir: string, eventLog: ReturnType<typeof fakeEventLog>, withImage: boolean) {
    await writeEvidence(sessionDir, {
      version: 1, askId: "parent", action: "analyze-screen", modelId: "m", systemPrompt: "SYS", volatileSuffix: "VOL",
      imageRef: withImage ? "screenshots/x.png" : null, toolResults: [{ toolName: "searchProfileNotes", input: { query: "q" }, output: { matches: [] } }], locale: "en",
    });
    await eventLog.append({ kind: "ask", t: 1, askId: "parent", action: "analyze-screen", question: null, answer: "ORIGINAL", evidenceRef: "evidence/parent.json" });
  }

  it("replays the original prompt, the answer, and the explain instruction; appends an explanation event; leaves the parent untouched", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, true);
    let seen: ProviderRequest | null = null;
    const port: ProviderPort = { sendToProvider: (request) => { seen = request; return fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]).sendToProvider(request); } };
    const readScreenshotAsDataUrl = vi.fn(async () => "data:image/png;base64,QUJD");
    const resolveProvider = vi.fn(async () => ({ ok: true as const, port, modelId: "m2", reasoningMode: "gemini" as const }));

    const events = await drain(runAsk(
      { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
      { profilesRoot, eventLog, resolveProvider: fakeAskProviderResolver(resolveProvider), readScreenshotAsDataUrl, getLocale: () => "en", getSessionDir: () => sessionDir },
      "exp-1", unaborted(),
    ));

    expect(events.map((e) => e.type)).toEqual(["done"]);
    expect(resolveProvider).toHaveBeenCalledWith(expect.objectContaining({ notesTool: false }));
    expect(seen!.systemPrompt).toBe("SYS");
    expect(seen!.messages).toHaveLength(3);
    expect(seen!.messages[0]).toMatchObject({ role: "user" });
    expect(JSON.stringify(seen!.messages[0]!.content)).toContain("VOL");
    expect(JSON.stringify(seen!.messages[0]!.content)).toContain("QUJD");
    expect(seen!.messages[1]).toEqual({ role: "assistant", content: "ORIGINAL" });
    expect(seen!.messages[2]!.content).toContain(EXPLAIN_INSTRUCTION);
    expect(seen!.messages[2]!.content).toContain("searchProfileNotes({\"query\":\"q\"})");
    const appended = eventLog.append.mock.calls.at(-1)![0];
    expect(appended).toMatchObject({ kind: "explanation", explanationId: "exp-1", parentAskId: "parent", text: "BECAUSE", modelId: "m2" });
    expect(eventLog.append.mock.calls[0]![0]).toMatchObject({ answer: "ORIGINAL" });
  });

  it("errors, and appends nothing, when the parent or its evidence is missing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    const deps = { profilesRoot, eventLog, resolveProvider: fakeAskProviderResolver(vi.fn()), readScreenshotAsDataUrl: vi.fn(), getLocale: () => "en", getSessionDir: () => sessionDir };
    const noParent = await drain(runAsk({ profileSlug: profile.slug, action: "explain", question: null, parentAskId: "ghost" }, deps, "e", unaborted()));
    expect(noParent).toEqual([{ type: "error", message: "The original answer's evidence is no longer available." }]);
    await eventLog.append({ kind: "ask", t: 1, askId: "p2", question: "q", answer: "a" }); // legacy, no evidenceRef
    const noEvidence = await drain(runAsk({ profileSlug: profile.slug, action: "explain", question: null, parentAskId: "p2" }, deps, "e2", unaborted()));
    expect(noEvidence).toEqual([{ type: "error", message: "The original answer's evidence is no longer available." }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  it("never waits on the cutoff and passes a typed refinement through", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    const prepare = vi.fn();
    let seen: ProviderRequest | null = null;
    const port: ProviderPort = { sendToProvider: (request) => { seen = request; return fakePort([{ type: "done", text: "x", finishReason: "stop" }]).sendToProvider(request); } };
    await drain(runAsk(
      { profileSlug: profile.slug, action: "explain", question: "in Spanish", parentAskId: "parent", captureCutoff: { atEpochMs: 5, lastFrameIndexByChannel: { mic: 1, system: 1 } } },
      { profilesRoot, eventLog, resolveProvider: fakeAskProviderResolver(async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" })), readScreenshotAsDataUrl: vi.fn(), getLocale: () => "en", getSessionDir: () => sessionDir, prepareContext: { prepare, awaitDecision: vi.fn() } },
      "e3", unaborted(),
    ));
    expect(prepare).not.toHaveBeenCalled();
    expect(seen!.messages[2]!.content).toContain("The person adds: in Spanish");
  });
});
```

- [ ] **Step 2: Run to verify failure** — `bun run --cwd apps/desktop test -- ask-session` → FAIL.

- [ ] **Step 3: Implement**

In `runAsk`, replace the block-1 `if (action === "explain") { error }` with a call `yield* runExplain(request, deps, askId, signal); return;` and add below `runAsk`:

```ts
const EVIDENCE_UNAVAILABLE = "The original answer's evidence is no longer available.";

async function* runExplain(
  request: AskRequest,
  deps: AskSessionDeps,
  explanationId: string,
  signal: AbortSignal,
): AsyncGenerator<AskStreamEvent, void, unknown> {
  const sessionDir = deps.getSessionDir();
  const parentAskId = request.parentAskId ?? "";
  const parent = (await deps.eventLog.readAll()).find(
    (event): event is AskEvent => isAskEvent(event) && event.askId === parentAskId,
  );
  const snapshot = sessionDir && parent?.evidenceRef ? await readEvidence(sessionDir, parentAskId) : null;
  if (!parent || !snapshot) {
    yield { type: "error", message: EVIDENCE_UNAVAILABLE };
    return;
  }

  const profileDoc = await readProfileDocument(deps.profilesRoot, request.profileSlug);
  if (!profileDoc) {
    yield { type: "error", message: `No profile found at slug "${request.profileSlug}".` };
    return;
  }
  const result = await deps.resolveProvider({
    slug: request.profileSlug,
    confidential: profileDoc.confidential,
    model: profileDoc.model,
    notesTool: false,
  });
  if (!result.ok) {
    yield { type: "refused", reason: result.reason };
    return;
  }

  const originalContent: ProviderContentPart[] = [{ type: "text", text: snapshot.volatileSuffix }];
  if (snapshot.imageRef) {
    const dataUrl = await deps.readScreenshotAsDataUrl(snapshot.imageRef);
    const imagePart = dataUrl ? parseDataUrl(dataUrl) : null;
    if (imagePart) originalContent.push(imagePart);
  }
  const toolSection =
    snapshot.toolResults.length === 0
      ? ""
      : `\n\n## Notes consulted for the original answer\n${snapshot.toolResults
          .map((r) => `- ${r.toolName}(${JSON.stringify(r.input)}): ${JSON.stringify(r.output)}`)
          .join("\n")}`;

  const providerRequest: ProviderRequest = {
    model: result.modelId,
    systemPrompt: snapshot.systemPrompt,
    messages: [
      { role: "user", content: originalContent },
      { role: "assistant", content: parent.answer },
      { role: "user", content: `${actionQuestion(EXPLAIN_INSTRUCTION, request.question)}${toolSection}` },
    ],
  };

  let finalText: string | null = null;
  let sawError = false;
  for await (const event of result.port.sendToProvider(providerRequest, signal)) {
    yield event;
    if (event.type === "done") finalText = event.text;
    if (event.type === "error") sawError = true;
  }
  if (!sawError && finalText !== null && !signal.aborted) {
    await deps.eventLog.append({
      t: Date.now(),
      kind: "explanation",
      explanationId,
      parentAskId,
      text: finalText,
      modelId: result.modelId,
    });
  }
}
```

Imports: `readEvidence` from `./evidence-store`; `EXPLAIN_INSTRUCTION` from core-instructions; `isAskEvent`, `AskEvent` from session-context. `parseDataUrl` already exists in the file.

- [ ] **Step 4: Run to verify pass** — `bun run --cwd apps/desktop test -- ask-session` → PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/ai
git commit -m "feat(desktop): explain action replays the original evidence and stores a linked explanation"
```

---

### Task 4: Explain solution in the renderer

**Files:**

- Modify: `packages/i18n/messages/en.json`, `es.json` — `thread.explainSolution` ("Explain solution" / "Explicar la solución"), `thread.explanationLabel` ("Explanation" / "Explicación"), `thread.explanationPending` ("Preparing the explanation…" / "Preparando la explicación…"), `thread.explainUnavailable` ("Explanation unavailable for this answer." / "No hay explicación disponible para esta respuesta.")
- Modify: `apps/desktop/src/renderer/src/features/thread/ask-bubble.tsx`, `ask-bubble.test.tsx`, `ask-bubble.module.css`
- Modify: `apps/desktop/src/renderer/src/features/thread/thread-view.tsx` (new `onExplain` prop threaded to `AskBubble`)
- Modify: `apps/desktop/src/renderer/src/features/panel/thread-tab.tsx`, `panel.tsx` (wire `onExplain` to the composer's `ask`)
- Modify: `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx` (expose an imperative `explain(parentAskId)` through a new prop `explainRef`)
- Modify: `apps/desktop/src/renderer/src/features/panel/answers-tab.tsx`, `answers-tab.test.tsx`

**Design:** the composer owns the single `useAsk` instance and its streaming state, so Explain must run through it. `AskPanel` accepts `explainRequestRef?: MutableRefObject<((parentAskId: string) => void) | null>`; on mount it assigns a function that sets `inFlight = { question: null, action: "explain", parentAskId }` and calls `ask({ profileSlug, action: "explain", question: null, parentAskId })`. `PendingAsk` gains `parentAskId?: string`. `Panel` holds the ref, passes `onExplain={(id) => explainRequestRef.current?.(id)}` down to `ThreadTab` → `ThreadView` → `AskBubble`, and passes the pending explanation (when `pendingAsk.action === "explain"`) to `ThreadTab` as `pendingExplanation: { parentAskId, text }` so the parent bubble shows the provisional block; the durable `explanation` event replaces it through the usual projection.

- [ ] **Step 1: Write the failing tests**

`ask-bubble.test.tsx`:

```ts
it("offers Explain solution only for a completed, evidenced, non-explain row without an explanation", () => {
  const onExplain = vi.fn();
  const base = { kind: "ask" as const, t: 1, question: "q", answer: "a", askId: "a1", evidenceRef: "evidence/a1.json", action: "ask" as const };
  const { rerender } = render(<AskBubble row={base} focused={false} locale="en" onExplain={onExplain} />);
  fireEvent.click(screen.getByRole("button", { name: messages.en.thread.explainSolution }));
  expect(onExplain).toHaveBeenCalledWith("a1");

  rerender(<AskBubble row={{ ...base, explanation: { text: "because", t: 2 } }} focused={false} locale="en" onExplain={onExplain} />);
  expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
  expect(screen.getByText("because")).toBeInTheDocument();

  rerender(<AskBubble row={{ ...base, evidenceRef: undefined }} focused={false} locale="en" onExplain={onExplain} />);
  expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
});

it("renders a pending explanation block while it streams", () => {
  render(<AskBubble row={{ kind: "ask", t: 1, question: "q", answer: "a", askId: "a1", evidenceRef: "e" }} focused={false} locale="en" pendingExplanation="partial" />);
  expect(screen.getByText("partial")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
});
```

`panel.test.tsx` (integration through the fake api):

```ts
it("Explain solution on a thread answer sends an explain action for that askId", async () => {
  const user = userEvent.setup();
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "interview" },
    threadEvents: [{ kind: "ask", t: 1, question: "q", answer: "a", askId: "a1", evidenceRef: "evidence/a1.json", action: "ask" }],
    askEvents: [],
  });
  renderPanel({ tab: "thread" }); // the file's existing helper
  await user.click(await screen.findByRole("button", { name: messages.en.thread.explainSolution }));
  await waitFor(() => expect(state.askCalls).toHaveLength(1));
  expect(state.askCalls[0]).toMatchObject({ action: "explain", parentAskId: "a1", question: null });
  expect(state.askCalls[0]!.captureCutoff).toBeNull();
});
```

`answers-tab.test.tsx`: a row with an `explanation` event for its `askId` renders the explanation text under the answer with the `thread.explanationLabel` heading.

- [ ] **Step 2: Run to verify failure** — `bun run --cwd apps/desktop test -- ask-bubble panel answers-tab` → FAIL.

- [ ] **Step 3: Implement**

`ask-bubble.tsx`: new props `onExplain?: (askId: string) => void; pendingExplanation?: string | null`. After `SourceBadges`:

```tsx
      {isCompleted && (row.explanation || pendingExplanation) && (
        <div className={styles.explanation} data-testid="explanation">
          <p className={styles.explanationLabel}>{t("thread.explanationLabel")}</p>
          {row.explanation ? <AnswerMarkdown text={row.explanation.text} /> : pendingExplanation ? <AnswerMarkdown text={pendingExplanation} /> : <p className={styles.pending}>{t("thread.explanationPending")}</p>}
        </div>
      )}
      {isCompleted && onExplain && row.askId && row.evidenceRef && row.action !== "explain" && !row.explanation && pendingExplanation === undefined && (
        <Button type="button" variant="ghost" className={styles.explainButton} onClick={() => onExplain(row.askId!)}>
          {t("thread.explainSolution")}
        </Button>
      )}
```

Note: `pendingExplanation === undefined` means "no explain in flight for this row"; `null`/`""` means in flight with no text yet (render the pending line). Add `row.explanation`, `row.evidenceRef`, `onExplain`, `pendingExplanation` to `areEqual`. CSS: `.explanation { margin-top: .5rem; border-left: 2px solid var(--border); padding-left: .5rem; } .explanationLabel { font-size: .75rem; opacity: .7; } .explainButton { margin-top: .25rem; }` (use the module's existing tokens; if `--border` is absent, use the token `speech-bubble.module.css` uses for its border).

`thread-view.tsx`: props `onExplain?`, `pendingExplanation?: { parentAskId: string; text: string } | null`; pass `onExplain` and `pendingExplanation={pendingExplanation?.parentAskId === row.askId ? pendingExplanation.text : undefined}` to each `AskBubble`.

`ask-panel.tsx`: prop `explainRequestRef?: MutableRefObject<((parentAskId: string) => void) | null>`; `useEffect(() => { if (!explainRequestRef) return; explainRequestRef.current = (parentAskId) => { if (isDisabled || !profileSlug || isAsking) return; setCaptureFailed(false); setInFlight({ question: null, action: "explain", parentAskId }); ask({ profileSlug, action: "explain", question: null, parentAskId }); }; return () => { explainRequestRef.current = null; }; }, [ask, explainRequestRef, isAsking, isDisabled, profileSlug]);`. `PendingAsk` gains `parentAskId?: string` and the reporting effect includes it.

`panel.tsx`: `const explainRequestRef = useRef<((id: string) => void) | null>(null);` passed to `AskPanel`; `ThreadTab` receives `onExplain={(id) => explainRequestRef.current?.(id)}` and `pendingExplanation={pendingAsk?.action === "explain" && pendingAsk.parentAskId ? { parentAskId: pendingAsk.parentAskId, text: pendingAsk.answer } : null}`; the synthesized provisional `ask` row is NOT added when `pendingAsk.action === "explain"`. The "landed" effect for an explain pending compares against `explanation` events: `event.kind === "explanation" && event.parentAskId === pending.parentAskId && event.text === pending.answer`.

`answers-tab.tsx`: build `const explanations = new Map(events.filter(isExplanationEvent).map((e) => [e.parentAskId, e]))`; under each answer, if `ask.askId && explanations.get(ask.askId)`, render the label and `AnswerMarkdown`.

- [ ] **Step 4: Run to verify pass** — `bun run --cwd apps/desktop test` (renderer project) → PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages apps/desktop/src/renderer
git commit -m "feat(desktop): Explain solution button on completed answers, streamed under the parent"
```

---

### Task 5: Gate and record

- [ ] `bun run build --filter='@invisible-assistant/*' && bun run verify` → exit 0.
- [ ] Manual: Analyze screen over a code problem, then Explain solution → the explanation streams under the same bubble; the original answer text is unchanged (compare the `ask` event line in `events.jsonl` before and after); the Explain button disappears after the explanation lands; a legacy session's answers show no Explain button.
- [ ] Append `## Assist block 2 — Explain solution` to `docs/progress.md` (built, gate table, manual outcomes) and tick block 2 in the plan index.
- [ ] `git commit -m "docs(desktop): record Assist block 2"`.

## Self-review against the spec

§5.2 → Task 1. §6.1 snapshot fields and atomic write → Task 2. §6.2 steps 1–4 → Task 3 (missing evidence error text verbatim; `notesTool: false`; three-message replay; tool section; no snapshot rewrite). §6.3 → Task 4 (button conditions, provisional block, Answers tab). Text-only local model with an image: the existing local-provider image refusal surfaces as the provider's `error` event through the same stream; covered by the existing local-provider test, not duplicated here.

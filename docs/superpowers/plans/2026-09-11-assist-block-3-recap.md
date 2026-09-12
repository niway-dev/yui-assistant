# Assist Block 3 — Manual Recap, Recaps tab, and checkpoint reuse

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Recap button that summarises the spoken conversation up to a frozen cutoff into one durable `recap` event, using a local text model by default; a Recaps tab that lists those events; and bounded transcripts that reuse the latest recap as a checkpoint.

**Architecture:** `packages/overlay-core/src/recap.ts` holds the pure parts (event type, chunking, instruction text, result assembly). `apps/desktop/src/main/ai/recap-session.ts` runs the job (barrier, chunk loop, single flight, persistence) with an injected provider resolver. `recap.ipc.ts` exposes `recap:generate`, progress and failure broadcasts, and the pending decision mirror of Ask. The renderer adds a Recap action, a Recaps tab and a settings field for the recap provider.

**Tech Stack:** as block 1.

**Spec:** `docs/superpowers/specs/2026-09-11-assist-and-prompt-redesign-design.md` sections 5.3, 7, 10.

**Depends on:** block 1 merged (`buildBoundedTranscript` with `checkpoint`, action row with the disabled Recap button, `mergeTurns`).

## Global Constraints

Same as block 1. Additionally: the post-session digest (`digest.ts`, `session-manager.ts`'s `runDigestDetached`) is not modified; no cloud call may happen for a recap unless `recapReasoningMode === "gemini"` and the profile is not confidential.

---

### Task 1: `RecapEvent`, chunking and instruction in overlay-core

**Files:**

- Create: `packages/overlay-core/src/recap.ts`, `recap.test.ts`
- Modify: `packages/overlay-core/src/session-context.ts`, `event-log.ts` (+test), `thread-view.ts` (+test), `transcript-md.ts` (+test), `package.json` (exports)

**Interfaces:**

- Produces:

  ```ts
  // session-context.ts
  export interface RecapEvent extends BaseSessionEvent { kind: "recap"; recapId: string; coverageStartMs: number; coverageEndMs: number; predecessorRecapId?: string; text: string; modelId: string; chunks: number; }
  export function isRecapEvent(event: SessionEvent): event is RecapEvent;
  // thread-view.ts
  export interface RecapThreadRow { kind: "recap"; recapId: string; coverageStartMs: number; coverageEndMs: number; text: string; t: number; }
  // recap.ts
  export const RECAP_INSTRUCTIONS: string;
  export const RECAP_CHUNK_MAX_CHARS = 16_000;
  export function latestRecap(events: readonly SessionEvent[]): RecapEvent | null;
  export function chunkTurns(turns: readonly TranscriptTurn[], maxChars: number): TranscriptTurn[][];
  export function renderChunk(turns: readonly TranscriptTurn[]): string;              // "them: ...\nme: ..."
  export function recapUserContent(previous: string | null, chunk: string): string;  // "## Previous recap\n...\n\n## New conversation\n..."
  export function recapLead(text: string): string;                                     // the line after "## Summary", or the first non-empty line
  ```

- [ ] **Step 1: Write the failing tests**

`recap.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { TranscriptTurn } from "./bounded-transcript";
import { RECAP_INSTRUCTIONS, chunkTurns, latestRecap, recapLead, recapUserContent, renderChunk } from "./recap";

const turn = (i: number, text = `t${i}`): TranscriptTurn => ({ speaker: i % 2 ? "me" : "them", text, startMs: i * 1000, endMs: i * 1000 });

describe("recap helpers", () => {
  it("the instruction fixes the four sections", () => {
    for (const h of ["## Summary", "## Agreements", "## Open points", "## Next steps"]) expect(RECAP_INSTRUCTIONS).toContain(h);
  });
  it("chunks turns chronologically under the char budget, never splitting a turn", () => {
    const turns = Array.from({ length: 6 }, (_, i) => turn(i, "x".repeat(40)));
    const chunks = chunkTurns(turns, 100);
    expect(chunks.map((c) => c.length)).toEqual([2, 2, 2]);
    expect(chunks.flat()).toEqual(turns);
    expect(chunkTurns([turn(0, "x".repeat(500))], 100)).toHaveLength(1); // an oversized single turn still ships
  });
  it("renders a chunk one line per turn and builds the user content", () => {
    expect(renderChunk([turn(0, "a"), turn(1, "b")])).toBe("them: a\nme: b");
    expect(recapUserContent(null, "them: a")).toBe("## Previous recap\n(none)\n\n## New conversation\nthem: a");
    expect(recapUserContent("## Summary\nS", "me: b")).toBe("## Previous recap\n## Summary\nS\n\n## New conversation\nme: b");
  });
  it("finds the latest recap by coverage end and extracts the lead", () => {
    const events = [
      { kind: "recap" as const, t: 5, recapId: "r1", coverageStartMs: 0, coverageEndMs: 4, text: "## Summary\nFirst.\n## Agreements\n- none", modelId: "m", chunks: 1 },
      { kind: "recap" as const, t: 9, recapId: "r2", coverageStartMs: 0, coverageEndMs: 8, text: "## Summary\nSecond.", modelId: "m", chunks: 1 },
    ];
    expect(latestRecap(events)?.recapId).toBe("r2");
    expect(latestRecap([])).toBeNull();
    expect(recapLead(events[0]!.text)).toBe("First.");
    expect(recapLead("no headings here")).toBe("no headings here");
  });
});
```

`event-log.test.ts`: a well-formed `recap` event validates; one missing `coverageEndMs` does not. `thread-view.test.ts`: a `recap` event projects to `{ kind: "recap", recapId, coverageStartMs, coverageEndMs, text, t }`. `transcript-md.test.ts`: renders `## Recap (HH:MM–HH:MM)` followed by the text (use `formatClock` from `bounded-transcript.ts`).

- [ ] **Step 2: Run to verify failure** — `bun run --cwd packages/overlay-core test -- recap event-log thread-view transcript-md` → FAIL.

- [ ] **Step 3: Implement**

`session-context.ts`: add `RecapEvent` (fields above, with doc "A manual recap of spoken conversation up to `coverageEndMs` (spec 2026-09-11 §7). One event per activation; never rewritten."), add to the `SessionEvent` union, add `isRecapEvent`.

`event-log.ts`: add `"recap"` to `VALID_KINDS`; case:

```ts
    case "recap":
      return typeof record.recapId === "string" && isFiniteNumber(record.coverageStartMs) && isFiniteNumber(record.coverageEndMs) &&
        (record.predecessorRecapId === undefined || typeof record.predecessorRecapId === "string") &&
        typeof record.text === "string" && typeof record.modelId === "string" && isFiniteNumber(record.chunks);
```

with `const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);`.

`thread-view.ts`: `RecapThreadRow`, add to `ThreadRow`, case `"recap"` pushes the row.

`transcript-md.ts`: `else if (isRecapEvent(event)) { lines.push(\`## Recap (${formatClock(event.coverageStartMs)}–${formatClock(event.coverageEndMs)})\`); lines.push(event.text); }`.

`recap.ts`:

```ts
import type { TranscriptTurn } from "./bounded-transcript";
import { isRecapEvent, type RecapEvent, type SessionEvent } from "./session-context";

export const RECAP_INSTRUCTIONS = `You maintain a running recap of one spoken conversation. Merge the previous
recap with the new conversation into one updated recap. Keep only what was
actually said; never infer or invent. When the new conversation corrects an
earlier point, keep the corrected version and drop the old one.

Output exactly these four sections, in this order, in the language of the
conversation, and nothing else:

## Summary
One sentence.

## Agreements
- bullet per agreement, or "- none"

## Open points
- bullet per unresolved question or disagreement, or "- none"

## Next steps
- bullet per action with who owns it when stated, or "- none"

Keep the whole recap under 200 words.`;

export const RECAP_CHUNK_MAX_CHARS = 16_000;

export function latestRecap(events: readonly SessionEvent[]): RecapEvent | null {
  let latest: RecapEvent | null = null;
  for (const event of events) {
    if (isRecapEvent(event) && (!latest || event.coverageEndMs > latest.coverageEndMs)) latest = event;
  }
  return latest;
}

export function renderChunk(turns: readonly TranscriptTurn[]): string {
  return turns.map((turn) => `${turn.speaker}: ${turn.text}`).join("\n");
}

export function chunkTurns(turns: readonly TranscriptTurn[], maxChars: number): TranscriptTurn[][] {
  const chunks: TranscriptTurn[][] = [];
  let current: TranscriptTurn[] = [];
  let size = 0;
  for (const turn of turns) {
    const line = `${turn.speaker}: ${turn.text}`.length + 1;
    if (current.length > 0 && size + line > maxChars) { chunks.push(current); current = []; size = 0; }
    current.push(turn);
    size += line;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function recapUserContent(previous: string | null, chunk: string): string {
  return `## Previous recap\n${previous?.trim() || "(none)"}\n\n## New conversation\n${chunk}`;
}

export function recapLead(text: string): string {
  const lines = text.split("\n").map((l) => l.trim());
  const i = lines.findIndex((l) => l.toLowerCase() === "## summary");
  const after = i >= 0 ? lines.slice(i + 1).find((l) => l.length > 0 && !l.startsWith("#")) : undefined;
  return after ?? lines.find((l) => l.length > 0) ?? "";
}
```

Add `"./recap"` to exports (src and dist lines).

- [ ] **Step 4: Run to verify pass** — `bun run --cwd packages/overlay-core test` → PASS; `bun run build --filter='@invisible-assistant/*' && bun run check-types` → 0 (add no-op `case "recap"` where an exhaustive switch complains).

- [ ] **Step 5: Commit** — `git commit -m "feat(overlay-core): recap events, chunking and the recap instruction"`.

---

### Task 2: `recapReasoningMode` setting

**Files:**

- Modify: `apps/desktop/src/shared/types/settings.ts`, `settings-validation.ts` (+test), `apps/desktop/src/main/infrastructure/settings-store.ts` (+test)
- Modify: `apps/desktop/src/renderer/src/features/settings/settings-page.tsx` (+test), `apps/desktop/src/renderer/src/test/fake-api.ts` (default settings), `packages/i18n/messages/{en,es}.json`

- [ ] **Step 1: Tests** — `settings-validation.test.ts`: `validateSettingsPatch({ recapReasoningMode: "local-llama" })` returns it; `"cloud"` throws. `settings-store.test.ts`: a file without the field reads `recapReasoningMode: "local-llama"`; an invalid stored value falls back. `settings-page.test.tsx`: a select labelled `messages.en.settings.recapReasoningMode` changes the setting to `"gemini"` through `state.settings`.

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement** — `AppSettings.recapReasoningMode: ReasoningMode` (doc: "Which engine manual Recap uses. Defaults to local so a recap never spends cloud tokens unless chosen; a confidential profile is forced local regardless (`resolveReasoningMode`)."). Add to `SETTINGS_PATCH_FIELDS` and `FIELD_VALIDATORS` (`isReasoningMode`). `SettingsStore`: default `"local-llama"`, sanitize line mirroring `reasoningMode`. i18n: `settings.recapReasoningMode` ("Recap engine" / "Motor de resúmenes"), `settings.recapReasoningModeHint` ("Manual recaps run on this engine. Local costs no tokens." / "Los resúmenes manuales usan este motor. El local no gasta tokens."). Settings page: a row identical to the reasoning-mode row, bound to `recapReasoningMode`, reusing `REASONING_MODE_LABEL`. Fake api and test `settings()` helpers gain the field. `DEFAULT_SESSION_SETTINGS` in fake-api is untouched (session settings do not carry it).

- [ ] **Step 4: Verify** — `bun run --cwd apps/desktop test -- settings` → PASS; rebuild i18n; `check-types` → 0.

- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): recap engine setting, local by default"`.

---

### Task 3: `runRecap` in main

**Files:**

- Create: `apps/desktop/src/main/ai/recap-session.ts`, `recap-session.test.ts`
- Modify: `apps/desktop/src/main/session/session-manager.ts` (`RecapProviderResolver` brand, `buildRecapProviderResolver`, `fakeRecapProviderResolver`)
- Modify: `apps/desktop/src/shared/types/recap.ts` (new) and `apps/desktop/src/shared/types/index.ts`

**Interfaces:**

- Produces:

  ```ts
  // shared/types/recap.ts
  export interface RecapGenerateRequest { captureCutoff: CaptureCutoff | null }
  export interface RecapStartResult { recapId: string; alreadyRunning: boolean }
  export type RecapStreamEvent =
    | { type: "progress"; chunk: number; chunks: number }
    | { type: "context-incomplete"; pendingSegments: number; reason: string }
    | { type: "done" }
    | { type: "failed"; message: string }
    | { type: "cancelled" };
  // session-manager.ts
  export type RecapProviderResolver = ((profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>) & { readonly [RECAP_BRAND]: true };
  export function buildRecapProviderResolver(deps: { getRecapReasoningMode: () => ReasoningMode; resolveProviderWithMode: ReasoningProviderResolverDeps["resolveProviderWithMode"] }): RecapProviderResolver;
  export function fakeRecapProviderResolver(fn): RecapProviderResolver;
  // recap-session.ts
  export interface RecapSessionDeps { profilesRoot: string; eventLog: AskSessionEventLog; resolveProvider: RecapProviderResolver; prepareContext?: AskContextPreparation; now?: () => number; }
  export function runRecap(profileSlug: string, cutoff: CaptureCutoff | null, deps: RecapSessionDeps, recapId: string, signal: AbortSignal): AsyncGenerator<RecapStreamEvent, void, unknown>;
  ```

- [ ] **Step 1: Write the failing tests** (`recap-session.test.ts`, same helpers style as `ask-session.test.ts`)

```ts
const speech = (t: number, speaker: "me" | "them", text: string): SessionEvent => ({ kind: "speech", t, speaker, text });

it("first recap: chunks the conversation, calls the provider once per chunk carrying the running summary, and appends one recap event", async () => {
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  for (let i = 0; i < 6; i++) await eventLog.append(speech(1000 + i * 1000, i % 2 ? "me" : "them", "w".repeat(3000)));
  const requests: ProviderRequest[] = [];
  let n = 0;
  const port: ProviderPort = { sendToProvider: (request) => { requests.push(request); n += 1; return fakePort([{ type: "done", text: `## Summary\nS${n}\n## Agreements\n- none\n## Open points\n- none\n## Next steps\n- none`, finishReason: "stop" }]).sendToProvider(request); } };
  const events = await drain(runRecap(profile.slug, null, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(async () => ({ ok: true, port, modelId: "local-x", reasoningMode: "local-llama" })) }, "r1", unaborted()));
  // 6 turns × ~3006 chars = ~18k chars → 2 chunks at 16k
  expect(events).toEqual([{ type: "progress", chunk: 1, chunks: 2 }, { type: "progress", chunk: 2, chunks: 2 }, { type: "done" }]);
  expect(requests).toHaveLength(2);
  expect(requests[0]!.systemPrompt).toBe(RECAP_INSTRUCTIONS);
  expect(requests[0]!.messages[0]!.content).toContain("## Previous recap\n(none)");
  expect(requests[1]!.messages[0]!.content).toContain("## Previous recap\n## Summary\nS1");
  const recap = eventLog.append.mock.calls.at(-1)![0] as RecapEvent;
  expect(recap).toMatchObject({ kind: "recap", recapId: "r1", coverageStartMs: 1000, coverageEndMs: 6000, modelId: "local-x", chunks: 2 });
  expect(recap.text).toContain("S2");
  expect(recap.predecessorRecapId).toBeUndefined();
});

it("second recap: reuses the predecessor and only processes newer speech", async () => {
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  await eventLog.append(speech(1000, "them", "old"));
  await eventLog.append({ kind: "recap", t: 1500, recapId: "r0", coverageStartMs: 1000, coverageEndMs: 1000, text: "## Summary\nOld.", modelId: "m", chunks: 1 });
  await eventLog.append(speech(2000, "me", "new"));
  const requests: ProviderRequest[] = [];
  const port: ProviderPort = { sendToProvider: (request) => { requests.push(request); return fakePort([{ type: "done", text: "## Summary\nMerged.", finishReason: "stop" }]).sendToProvider(request); } };
  await drain(runRecap(profile.slug, null, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(async () => ({ ok: true, port, modelId: "m", reasoningMode: "local-llama" })) }, "r1", unaborted()));
  expect(requests).toHaveLength(1);
  const content = requests[0]!.messages[0]!.content as string;
  expect(content).toContain("## Previous recap\n## Summary\nOld.");
  expect(content).toContain("me: new");
  expect(content).not.toContain("them: old");
  expect(eventLog.append.mock.calls.at(-1)![0]).toMatchObject({ kind: "recap", predecessorRecapId: "r0", coverageStartMs: 1000, coverageEndMs: 2000 });
});

it("fails without a provider call when nothing new was said, when the provider is refused, and on a mid-chunk error; appends nothing", async () => {
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  const resolve = vi.fn(async () => ({ ok: true as const, port: fakePort([{ type: "error", message: "boom" }]), modelId: "m", reasoningMode: "local-llama" as const }));
  const nothing = await drain(runRecap(profile.slug, null, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(resolve) }, "r", unaborted()));
  expect(nothing).toEqual([{ type: "failed", message: "Nothing to recap yet." }]);
  expect(resolve).not.toHaveBeenCalled();

  await eventLog.append(speech(1000, "them", "hi"));
  const refused = await drain(runRecap(profile.slug, null, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(async () => ({ ok: false, reason: "no local model", reasoningMode: "local-llama" })) }, "r", unaborted()));
  expect(refused).toEqual([{ type: "failed", message: "no local model" }]);

  const errored = await drain(runRecap(profile.slug, null, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(resolve) }, "r", unaborted()));
  expect(errored.at(-1)).toEqual({ type: "failed", message: "boom" });
  expect(eventLog.append.mock.calls.filter(([e]) => (e as SessionEvent).kind === "recap")).toHaveLength(0);
});

it("respects the cutoff and runs the preparation barrier like an ask", async () => {
  const profile = await createProfile(profilesRoot, { name: "P" });
  const eventLog = fakeEventLog();
  await eventLog.append(speech(1000, "them", "before"));
  await eventLog.append(speech(9000, "me", "after"));
  const prepare = vi.fn(async () => ({ pending: 0, reason: null }));
  const requests: ProviderRequest[] = [];
  const port: ProviderPort = { sendToProvider: (request) => { requests.push(request); return fakePort([{ type: "done", text: "## Summary\nx", finishReason: "stop" }]).sendToProvider(request); } };
  const cutoff = { atEpochMs: 5000, lastFrameIndexByChannel: { mic: 1, system: 1 } };
  await drain(runRecap(profile.slug, cutoff, { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(async () => ({ ok: true, port, modelId: "m", reasoningMode: "local-llama" })), prepareContext: { prepare, awaitDecision: vi.fn() } }, "r", unaborted()));
  expect(prepare).toHaveBeenCalledWith(cutoff, expect.anything());
  expect(requests[0]!.messages[0]!.content).not.toContain("after");
});
```

Also a `session-manager.test.ts` case: `buildRecapProviderResolver` calls `resolveProviderWithMode(profile, getRecapReasoningMode())` and never reads a session (its deps type has no `getCurrentSession`).

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement**

`shared/types/recap.ts` as in Interfaces (with doc comments). `session-manager.ts`: a third brand and builder mirroring `buildDigestProviderResolver` but reading `deps.getRecapReasoningMode()`; `fakeRecapProviderResolver`.

`recap-session.ts`:

```ts
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { mergeTurns } from "@invisible-assistant/overlay-core/bounded-transcript";
import { RECAP_CHUNK_MAX_CHARS, RECAP_INSTRUCTIONS, chunkTurns, latestRecap, recapUserContent, renderChunk } from "@invisible-assistant/overlay-core/recap";
import { readProfileDocument } from "@invisible-assistant/overlay-core/profile";
import type { RecapStreamEvent } from "@shared/types/recap";
import type { CaptureCutoff } from "@shared/types/transcription";
import type { AskContextPreparation, AskSessionEventLog } from "./ask-session";
import type { RecapProviderResolver } from "../session/session-manager";

export interface RecapSessionDeps {
  profilesRoot: string;
  eventLog: AskSessionEventLog;
  resolveProvider: RecapProviderResolver;
  prepareContext?: AskContextPreparation;
  now?: () => number;
}

export async function* runRecap(
  profileSlug: string,
  cutoff: CaptureCutoff | null,
  deps: RecapSessionDeps,
  recapId: string,
  signal: AbortSignal,
): AsyncGenerator<RecapStreamEvent, void, unknown> {
  // Same barrier as an Ask (spec §7.1 step 1), including the wait/proceed/cancel loop.
  if (cutoff && deps.prepareContext) {
    for (;;) {
      if (signal.aborted) { yield { type: "cancelled" }; return; }
      const outcome = await deps.prepareContext.prepare(cutoff, signal);
      if (signal.aborted) { yield { type: "cancelled" }; return; }
      if (outcome.pending === 0) break;
      yield { type: "context-incomplete", pendingSegments: outcome.pending, reason: outcome.reason ?? "Recent speech is still processing" };
      const decision = await deps.prepareContext.awaitDecision(recapId, signal);
      if (decision === "cancel" || signal.aborted) { yield { type: "cancelled" }; return; }
      if (decision === "proceed") break;
    }
  }

  const events = await deps.eventLog.readAll();
  const predecessor = latestRecap(events);
  const turns = mergeTurns(events, cutoff?.atEpochMs ?? null).filter(
    (turn) => !predecessor || turn.endMs > predecessor.coverageEndMs,
  );
  if (turns.length === 0) { yield { type: "failed", message: "Nothing to recap yet." }; return; }

  const profileDoc = await readProfileDocument(deps.profilesRoot, profileSlug);
  if (!profileDoc) { yield { type: "failed", message: `No profile found at slug "${profileSlug}".` }; return; }
  const result = await deps.resolveProvider({ slug: profileSlug, confidential: profileDoc.confidential, model: profileDoc.model, notesTool: false });
  if (!result.ok) { yield { type: "failed", message: result.reason }; return; }

  const chunks = chunkTurns(turns, RECAP_CHUNK_MAX_CHARS);
  let running: string | null = predecessor?.text ?? null;
  for (let i = 0; i < chunks.length; i++) {
    if (signal.aborted) { yield { type: "cancelled" }; return; }
    yield { type: "progress", chunk: i + 1, chunks: chunks.length };
    const response = await drainChunk(result.port.sendToProvider({
      model: result.modelId,
      systemPrompt: RECAP_INSTRUCTIONS,
      messages: [{ role: "user", content: recapUserContent(running, renderChunk(chunks[i]!)) }],
    }, signal));
    if (response.error !== null) { yield { type: "failed", message: response.error }; return; }
    if (response.text.trim().length === 0) { yield { type: "failed", message: "The model returned an empty recap." }; return; }
    running = response.text.trim();
  }

  await deps.eventLog.append({
    t: (deps.now ?? Date.now)(),
    kind: "recap",
    recapId,
    coverageStartMs: predecessor ? predecessor.coverageStartMs : turns[0]!.startMs,
    coverageEndMs: turns[turns.length - 1]!.endMs,
    ...(predecessor ? { predecessorRecapId: predecessor.recapId } : {}),
    text: running!,
    modelId: result.modelId,
    chunks: chunks.length,
  });
  yield { type: "done" };
}
```

`collectProviderResponse` in `provider-port.ts` does not surface an `error` event (verified 2026-09-11: it only returns on `done`), so `runRecap` drains the stream itself. Add to `recap-session.ts` and drop the `collectProviderResponse` import:

```ts
async function drainChunk(
  events: AsyncIterable<ProviderStreamEvent>,
): Promise<{ text: string; error: string | null }> {
  for await (const event of events) {
    if (event.type === "done") return { text: event.text, error: null };
    if (event.type === "error") return { text: "", error: event.message };
  }
  return { text: "", error: "The model ended without a result." };
}
```

(`ProviderStreamEvent` from `@invisible-assistant/overlay-core/provider-port`.)

- [ ] **Step 4: Verify** — `bun run --cwd apps/desktop test -- recap-session session-manager` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): runRecap chunks the conversation on the recap engine and stores one recap event"`.

---

### Task 4: `recap.ipc.ts`, preload, `DesktopApi.recap`

**Files:**

- Modify: `apps/desktop/src/shared/types/ipc.ts` (channels `recapGenerate: "recap:generate"`, `recapEvent: "recap:event"`, `recapResolvePending: "recap:resolve-pending"`)
- Modify: `apps/desktop/src/shared/types/electron-api.ts`:
  ```ts
  recap: {
    generate(request: RecapGenerateRequest): Promise<RecapStartResult>;
    onEvent(listener: (payload: { recapId: string; event: RecapStreamEvent }) => void): () => void;
    resolvePending(recapId: string, decision: AskPendingDecision): Promise<void>;
  };
  ```
- Create: `apps/desktop/src/main/ipc/recap.ipc.ts`, `recap.ipc.test.ts`
- Modify: `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/renderer/src/test/fake-api.ts`

**Design:** `registerRecapIpc({ recapDeps: RecapSessionDeps (eventLog wrapped like ask.ipc's to broadcast thread:event-appended), getCurrentSession: () => CurrentSession | null, prepareContext })` returns `{ abortAll(): void }`. `recap:generate` returns `{ recapId, alreadyRunning: true }` when a recap is in flight for the current session; otherwise generates `randomBytes(8).toString("hex")`, runs `runRecap` detached, broadcasts every yielded event on `recap:event` to all windows, and clears the in-flight flag in `finally`. No session → throws `"recap:generate requires an active session"`. `prepareContext` is built exactly as in `ask.ipc.ts`; extract that builder into `apps/desktop/src/main/ipc/context-preparation.ts` (`buildContextPreparation(transcription, decisions)`) and use it from both IPC modules so the barrier code exists once. `abortAll` is called from the same place `askIpc.abortAll()` is (session close).

- [ ] **Step 1: Tests** (`recap.ipc.test.ts`, mocking `electron` like `ask.ipc.test.ts`): generate returns an id and broadcasts `progress`/`done`; a second generate while running returns the same id with `alreadyRunning: true`; no session throws; `resolve-pending` forwards a decision.

- [ ] **Step 2–4:** implement, run `bun run --cwd apps/desktop test -- recap.ipc ask.ipc context-preparation` → PASS; `check-types` → 0. Fake api: `recap.generate` records calls into `state.recapCalls`, returns `{ recapId: "fake-recap-N", alreadyRunning: false }`, and after a macrotask delivers `initial.recapEvents ?? [{ type: "done" }]` plus, when `initial.recapResult` is given, emits it through `state.emitThreadEvent`.

- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): recap IPC with shared context preparation"`.

---

### Task 5: Recap button, Recaps tab, and checkpoint reuse

**Files:**

- Modify: `packages/i18n/messages/{en,es}.json` — `panel.recaps` ("Recaps" / "Resúmenes"), `panel.recapsEmpty` ("No recap yet. Press Recap to summarise the conversation so far." / "Aún no hay resúmenes. Pulsa Resumen para resumir la conversación hasta ahora."), `panel.recapCoverage` ("{start}–{end}" / same), `panel.recapExpand` ("Details" / "Detalles"), `ask.recapRunning` ("Recapping… ({chunk}/{chunks})" / "Resumiendo… ({chunk}/{chunks})"), `ask.recapFailed` ("Recap failed: {message}" / "El resumen falló: {message}"), `ask.recapDone` ("Recap saved." / "Resumen guardado.")
- Create: `apps/desktop/src/renderer/src/features/ask/use-recap.ts` (+test): `{ state: { status: "idle" | "running" | "context-incomplete" | "done" | "failed"; chunk; chunks; message }, generate(): void, resolvePending(decision) }`, requesting a cutoff via `window.api.ask.requestCaptureCutoff()` first, mirroring `use-ask.ts`.
- Modify: `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx` (+test): the Recap button becomes enabled (`disabled={isDisabled || isAsking || recap.state.status === "running"}`), calls `recap.generate()`, shows the running/failed/done line and the same wait/answer/cancel controls for `context-incomplete` as Ask uses.
- Create: `apps/desktop/src/renderer/src/features/panel/recaps-tab.tsx` (+test): filters `isRecapEvent`, newest first; card = lead (`recapLead`), coverage `formatClock(start)–formatClock(end)`, a `<details>` with the full `AnswerMarkdown`. Expanding is DOM only.
- Modify: `apps/desktop/src/renderer/src/features/panel/panel.tsx` (+test): `PANEL_TABS = ["answers", "thread", "checklist", "recaps"]`, icon `NotebookText`, label `panel.recaps`, badge = recap count, body renders `RecapsTab`.
- Modify: `apps/desktop/src/renderer/src/features/thread/thread-view.tsx` (+test): a `recap` row renders as a compact card (lead + coverage) via a new `recap-card.tsx`; `rowKey` handles it.
- Modify: `apps/desktop/src/main/ai/ask-session.ts` (+test): bounded transcript passes `checkpoint: latestRecap(events) ? { text, coverageEndMs } : null`.

- [ ] **Step 1: Tests**
  - `use-recap.test.ts`: `generate()` requests a cutoff and calls `recap.generate` with it; `progress` updates `chunk/chunks`; `failed` sets the message; `done` sets `done`.
  - `ask-panel.test.tsx`: clicking Recap calls `state.recapCalls` once; while running the button is disabled and the running line shows `1/2` after a progress event.
  - `recaps-tab.test.tsx`: two recap events render two cards newest first with leads and coverage; empty state text; expanding a card does not call any api (assert `state.recapCalls` stays 0 and `state.askCalls` stays 0).
  - `panel.test.tsx`: the fourth tab exists with badge count.
  - `ask-session.test.ts`: with a `recap` event at `coverageEndMs: 2000` and speech at 1000 and 3000, an assist-me payload contains `## Earlier conversation (recap up to` and `me: after` but not the 1000 speech text.

- [ ] **Step 2–4:** implement; `bun run --cwd apps/desktop test` → PASS; rebuild i18n; `check-types` → 0.

- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): Recap action, Recaps tab, and recap checkpoints in the bounded transcript"`.

---

### Task 6: Gate and record

- [ ] `bun run build --filter='@invisible-assistant/*' && bun run verify` → exit 0.
- [ ] Manual (requires a downloaded local model, or set the recap engine to Gemini for the trial and say so in the record): speak for two minutes with a partner, press Recap → progress line, then a card in Recaps and in the thread; press Assist me → the payload (log `assembled.volatileSuffix` temporarily under a `DEBUG_ASK_PAYLOAD` env check, removed before commit) shows the recap section and only newer turns; press Recap again with no new speech → "Nothing to recap yet."; switch the recap engine to local with no model downloaded → the resolver's reason is shown and no network call happens (check with the Gemini key removed).
- [ ] Append `## Assist block 3 — manual Recap` to `docs/progress.md`; tick block 3 in the plan index.
- [ ] `git commit -m "docs(desktop): record Assist block 3"`.

## Self-review against the spec

§5.3 → Task 1. §7.1 steps 1–6 → Task 3 (`runRecap`), Task 4 (IPC, single flight). §7.2 → Task 2 (setting) + Task 3 (third resolver; confidential forced local by `resolveReasoningMode`). §7.3 → Task 1 verbatim. §7.4 → Task 5 (tab, cards, checkpoint reuse). Digest untouched (constraint). Values: `RECAP_CHUNK_MAX_CHARS` = 16,000 (§10).

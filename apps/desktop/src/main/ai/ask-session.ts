/**
 * The Ask orchestration (D15: "a single entry point for asking"): reads a
 * profile, assembles the payload (stable prefix -> volatile suffix, N8),
 * resolves whether a reasoning provider may be used at all (the confidential
 * hard stop), and — if allowed — streams the provider's response, persisting
 * exactly the reference doc's own four-step flow (`09` §6):
 *
 * 1. The renderer creates a pending Ask row itself (this module never writes
 *    a "pending" event to the durable log — see step 3).
 * 2. Stream display text through the IPC transport (`AskStreamEvent`s, this
 *    generator's own yields).
 * 3. On successful completion, persist the completed `ask` event through
 *    the main-process session service (`deps.eventLog.append`) — once, with
 *    the final text, never before it is known.
 * 4. On failure/cancellation/refusal, no `ask` event is ever written — a
 *    partial or refused answer never becomes a completed durable event.
 */

import {
  readChecklist,
  readHistory,
  readProfileDocument,
  listNotes,
} from "@invisible-assistant/overlay-core/profile";
import { assemblePayload } from "@invisible-assistant/overlay-core/payload";
import type {
  PayloadStableInput,
  PayloadVolatileInput,
} from "@invisible-assistant/overlay-core/payload";
import type {
  ProviderContentPart,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type {
  AskEvent,
  AskSources,
  ExplanationEvent,
  SessionEvent,
} from "@invisible-assistant/overlay-core/session-context";
import { isAskEvent, isExplanationEvent } from "@invisible-assistant/overlay-core/session-context";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
  EXPLAIN_INSTRUCTION,
  actionQuestion,
  composeInstructions,
} from "@invisible-assistant/overlay-core/core-instructions";
import {
  BOUNDED_TRANSCRIPT_DEFAULTS,
  buildBoundedTranscript,
} from "@invisible-assistant/overlay-core/bounded-transcript";
import { effectiveAction, resolveSourcePolicy } from "@shared/source-policy";
import type { AskPendingDecision, AskRequest, AskStreamEvent } from "@shared/types/ask";
import type { CaptureCutoff } from "@shared/types/transcription";
import { log, logError, startTimer } from "../observability/log";
import type { AskProviderResolver } from "../session/session-manager";
import {
  evidenceRefFor,
  readEvidence,
  writeEvidence,
  type AskEvidenceSnapshot,
} from "./evidence-store";
import {
  ASK_FIRST_CHUNK_TIMEOUT_MS,
  ASK_NO_TERMINAL_MESSAGE,
  ASK_OVERALL_TIMEOUT_MS,
  ASK_TIMEOUT_MESSAGE,
  withDeadlines,
  type DeadlineKind,
} from "./ask-deadlines";

/**
 * Spec §7: "Three seconds is the provisional automatic preparation limit, not
 * a mandatory delay and not the language-model answer timeout." Provisional
 * until the benchmark measures it — nothing here has been timed yet.
 */
export const ASK_PREPARATION_LIMIT_MS = 3_000;

export interface AskSessionEventLog {
  append(event: SessionEvent): Promise<void>;
  readAll(): Promise<SessionEvent[]>;
}

/**
 * The capture-owner side of the cutoff protocol, injected because it needs the
 * transcription IPC surface and the engine — neither of which this module may
 * know about. `ask.ipc.ts` implements it.
 */
export interface AskContextPreparation {
  /** Runs the flush protocol and waits for the barrier; resolves with what is still pending. */
  prepare(
    cutoff: CaptureCutoff | null,
    signal: AbortSignal,
  ): Promise<{ pending: number; reason: string | null }>;
  /** Blocks until the renderer answers a `context-incomplete` event for this ask. */
  awaitDecision(askId: string, signal: AbortSignal): Promise<AskPendingDecision>;
}

export interface AskSessionDeps {
  profilesRoot: string;
  eventLog: AskSessionEventLog;
  /**
   * Injected so this module never has to know how a reasoning provider is
   * actually built — see `reasoning-provider.ts`. Testable with a trivial
   * fake. Typed `AskProviderResolver` (I1, `final-review.md`) rather than
   * the plain function shape so `index.ts`'s composition root cannot hand
   * this field the digest's resolver instead — the two are structurally
   * identical function types otherwise, and that swap would compile clean
   * and reintroduce N1 with every test still green. See
   * `session-manager.ts`'s own doc comment on the brand.
   */
  resolveProvider: AskProviderResolver;
  /** Reads a screenshot's bytes back as a `data:` URL — `screenshot-store.ts`'s own function, scoped to this build's screenshots root. `null` when unreadable. */
  readScreenshotAsDataUrl: (imageRef: string) => Promise<string | null>;
  /** Absent in tests that do not exercise the cutoff; absent at runtime only if no transcription subsystem is wired. */
  prepareContext?: AskContextPreparation;
  /** The app locale, read at ask time; drives the explanation language in the core instructions. */
  getLocale: () => string;
  /** Overrides the two `withDeadlines` timeouts; defaults to the exported constants. Tests inject milliseconds so nothing sleeps for real seconds. */
  deadlines?: { firstChunkMs: number; overallMs: number };
  /** The current session's folder, or `null` with no session — `SessionManager.getSessionDir()`. The evidence snapshot is written here; a `null` session dir means no snapshot and no `evidenceRef`. */
  getSessionDir: () => string | null;
}

const DATA_URL_PATTERN = /^data:([^;]+);base64,(.+)$/;

function parseDataUrl(dataUrl: string): ProviderContentPart | null {
  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match) return null;
  const [, mimeType, base64Data] = match;
  if (!mimeType || !base64Data) return null;
  return { type: "image", mimeType, base64Data };
}

/**
 * `ask.ipc.ts` is the one place that decides *why* a run's signal was
 * aborted — a Cancel button (`ask:cancel`, `controller.abort("user")`) versus
 * a session close (`abortAll()`, `controller.abort("session-closed")`) — and
 * passes that through as the signal's own `reason` rather than main having
 * to invent a second channel to carry it. Anything else (no reason, or an
 * older/foreign abort with a `DOMException` reason) is treated as
 * `"session-closed"`, the more common real-world cause and the safer default
 * for a log a person may hand to support.
 */
function cancelCause(signal: AbortSignal): "user" | "session-closed" {
  return signal.reason === "user" ? "user" : "session-closed";
}

/**
 * Runs one Ask end to end, yielding `AskStreamEvent`s as they occur. The
 * caller (`ask.ipc.ts`) is responsible for broadcasting each yielded event
 * over IPC — this generator itself never touches Electron. `askId` identifies
 * this run to the renderer's pending-decision reply; `signal` is aborted when
 * the session closes (spec §7: "Session close cancels preparation").
 */
export async function* runAsk(
  request: AskRequest,
  deps: AskSessionDeps,
  askId: string,
  signal: AbortSignal,
): AsyncGenerator<AskStreamEvent, void, unknown> {
  const action = effectiveAction(request);

  if (action === "explain") {
    yield* runExplain(request, deps, askId, signal);
    return;
  }

  // One clock for the rest of this run (spec §4.1): every event below
  // reports `ms` from this same origin, so "time to first token" and "total
  // time" are directly comparable in the log a person hands over after a
  // hang. Computed only past the explain branch above — `runExplain` starts
  // its own timer, so nothing here is used on that path, and anyone adding
  // policy enforcement above this point would otherwise believe it covers
  // Explain too.
  const elapsed = startTimer();
  const mode = request.mode ?? "context";
  const policy = resolveSourcePolicy(action, mode);

  if (policy.image === "required" && !request.imageRef) {
    yield { type: "error", message: "Analyze screen needs a screenshot." };
    return;
  }

  // Spec §7: a fixed barrier, a bounded wait, then the person decides. The
  // cutoff was frozen by the renderer at activation and travels through here
  // unchanged — later speech never extends the barrier, and a renewed wait
  // keeps the original cutoff rather than taking a fresh one.
  const cutoff = request.captureCutoff ?? null;
  if (policy.waitForCutoff && cutoff && deps.prepareContext) {
    for (;;) {
      if (signal.aborted) {
        log("warn", "ask.cancelled", { askId, ms: elapsed(), cause: cancelCause(signal) });
        yield { type: "cancelled" };
        return;
      }
      const outcome = await deps.prepareContext.prepare(cutoff, signal);
      // Spec §7: "Session close cancels preparation." A close during the wait
      // comes back as `pending: 0` — `waitForSettled` reports a cancelled wait
      // as nothing pending, because the barrier was abandoned rather than met
      // — so the count alone cannot tell "the audio is all in" from "there is
      // no longer a session to answer for". Without this check a closed
      // session still read its profile, built a transcript and called the
      // provider, and the ask emitted a stray `context-incomplete` first.
      if (signal.aborted) {
        log("warn", "ask.cancelled", { askId, ms: elapsed(), cause: cancelCause(signal) });
        yield { type: "cancelled" };
        return;
      }
      if (outcome.pending === 0) {
        log("debug", "ask.barrier", { askId, pending: 0, ms: elapsed(), decision: null });
        break;
      }
      yield {
        type: "context-incomplete",
        pendingSegments: outcome.pending,
        reason: outcome.reason ?? "Recent speech is still processing",
      };
      const decision = await deps.prepareContext.awaitDecision(askId, signal);
      log("debug", "ask.barrier", { askId, pending: outcome.pending, ms: elapsed(), decision });
      if (decision === "cancel" || signal.aborted) {
        // A person answering "cancel" in the pending-speech dialog is a user
        // cancellation even on a `signal` that never itself got aborted —
        // `cancelCause` only has a signal to read, so this path decides the
        // cause directly rather than asking it to guess from an unset reason.
        const cause = signal.aborted ? cancelCause(signal) : "user";
        log("warn", "ask.cancelled", { askId, ms: elapsed(), cause });
        yield { type: "cancelled" };
        return;
      }
      if (decision === "proceed") break;
    }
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
    // The boundary travels with the request: a request the policy excludes
    // profile material from must resolve to a provider with no notes tool,
    // or the model can read by tool call what this function refused to
    // assemble.
    notesTool: policy.profileMaterial,
  });

  if (!result.ok) {
    log("warn", "ask.refused", { askId, reason: result.reason });
    yield { type: "refused", reason: result.reason };
    return;
  }
  log("debug", "provider.resolved", {
    askId,
    reasoningMode: result.reasoningMode,
    model: result.modelId,
    notesTool: policy.profileMaterial,
  });

  const [notes, history, checklist, events] =
    policy.profileMaterial || policy.transcript === "bounded"
      ? await Promise.all([
          policy.profileMaterial
            ? listNotes(deps.profilesRoot, request.profileSlug)
            : Promise.resolve([]),
          policy.profileMaterial
            ? readHistory(deps.profilesRoot, request.profileSlug)
            : Promise.resolve({ content: "" }),
          policy.profileMaterial
            ? readChecklist(deps.profilesRoot, request.profileSlug)
            : Promise.resolve({ items: [] }),
          policy.transcript === "bounded"
            ? deps.eventLog.readAll()
            : Promise.resolve([] as SessionEvent[]),
        ])
      : ([[], { content: "" }, { items: [] }, [] as SessionEvent[]] as const);

  const stable: PayloadStableInput = {
    instructions: composeInstructions({
      locale: deps.getLocale(),
      profileInstructions: policy.profileInstructions ? profileDoc.instructions : null,
    }),
    notes: [
      ...notes.map((note) => ({ title: note.filename, content: note.content })),
      ...(history.content.trim().length > 0
        ? [{ title: "History", content: history.content }]
        : []),
    ],
    checklist: checklist.items.map((item) => ({ id: item.id, text: item.text })),
  };

  const boundedTranscript =
    policy.transcript === "bounded"
      ? buildBoundedTranscript(events, {
          ...BOUNDED_TRANSCRIPT_DEFAULTS,
          cutoffMs: cutoff?.atEpochMs ?? null,
        })
      : null;
  const transcript = boundedTranscript ? boundedTranscript.text : "(not included for this request)";

  const question =
    action === "assist-me"
      ? actionQuestion(ASSIST_ME_INSTRUCTION, request.question)
      : action === "analyze-screen"
        ? actionQuestion(ANALYZE_SCREEN_INSTRUCTION, request.question)
        : (request.question ?? "");

  const imageRef = policy.image === "forbidden" ? null : (request.imageRef ?? null);
  const volatile: PayloadVolatileInput = {
    transcript,
    image: imageRef ? { ref: imageRef } : null,
    question,
  };

  const assembled = assemblePayload(stable, volatile);

  const content: ProviderContentPart[] = [{ type: "text", text: assembled.volatileSuffix }];
  let imagePart: ProviderContentPart | null = null;
  if (imageRef) {
    const dataUrl = await deps.readScreenshotAsDataUrl(imageRef);
    imagePart = dataUrl ? parseDataUrl(dataUrl) : null;
    if (imagePart) content.push(imagePart);
  }
  // Bytes of the *decoded* image, never the data: URL string's own length —
  // base64 inflates size by roughly a third, and the data: URL prefix isn't
  // image data at all, so either would misreport what actually crossed into
  // the request.
  const imageBytes =
    imagePart && imagePart.type === "image"
      ? Buffer.from(imagePart.base64Data, "base64").length
      : null;

  const providerRequest: ProviderRequest = {
    model: result.modelId,
    systemPrompt: assembled.stablePrefix,
    messages: [{ role: "user", content }],
  };

  log("info", "ask.started", {
    askId,
    action,
    mode,
    profileSlug: request.profileSlug,
    confidential: profileDoc.confidential,
    reasoningMode: result.reasoningMode,
    model: result.modelId,
    notesTool: policy.profileMaterial,
    hasImage: imageBytes !== null,
    imageBytes,
    systemPromptChars: assembled.stablePrefix.length,
    userMessageChars: assembled.volatileSuffix.length,
    transcriptTurns: boundedTranscript?.includedTurns ?? null,
    transcriptOmitted: boundedTranscript?.omittedTurns ?? null,
  });

  let finalText: string | null = null;
  let sawError = false;
  let sawTerminal = false;
  let timedOutKind: DeadlineKind | null = null;

  // `runAsk` owns a controller of its own, chained to the incoming `signal`,
  // rather than reaching into the caller's controller (`ask.ipc.ts`'s
  // per-ask entry, which stays the cancellation point a later task wires to
  // a Cancel button). This is what lets a deadline abort the provider's HTTP
  // request without the caller's controller ever knowing a timeout fired —
  // two controllers by design, not duplication.
  const runController = new AbortController();
  if (signal.aborted) runController.abort();
  else signal.addEventListener("abort", () => runController.abort(), { once: true });

  const deadlines = deps.deadlines ?? {
    firstChunkMs: ASK_FIRST_CHUNK_TIMEOUT_MS,
    overallMs: ASK_OVERALL_TIMEOUT_MS,
  };

  const stream = withDeadlines(result.port.sendToProvider(providerRequest, runController.signal), {
    firstChunkMs: deadlines.firstChunkMs,
    overallMs: deadlines.overallMs,
    onTimeout: (kind) => {
      timedOutKind = kind;
      runController.abort();
    },
    signal: runController.signal,
  });

  let sawFirstChunk = false;
  const toolInputs = new Map<string, unknown>();
  const toolResults: AskEvidenceSnapshot["toolResults"] = [];
  for await (const event of stream) {
    if (!sawFirstChunk) {
      sawFirstChunk = true;
      log("info", "ask.first_chunk", { askId, ms: elapsed() });
    }
    if (event.type === "tool-call") {
      log("debug", "ask.tool_call", { askId, toolName: event.toolName });
      toolInputs.set(event.toolCallId, event.input);
    }
    if (event.type === "tool-result") {
      toolResults.push({
        toolName: event.toolName,
        input: toolInputs.get(event.toolCallId),
        output: event.output,
      });
    }
    yield event;
    if (event.type === "done") {
      finalText = event.text;
      log("info", "ask.finished", {
        askId,
        ms: elapsed(),
        answerChars: event.text.length,
        finishReason: event.finishReason,
        inputTokens: event.usage?.inputTokens ?? null,
        outputTokens: event.usage?.outputTokens ?? null,
        totalTokens: event.usage?.totalTokens ?? null,
        cachedTokens: event.usage?.cachedTokens ?? null,
      });
    }
    if (event.type === "error") {
      sawError = true;
      logError("ask-session:ask.failed", new Error(event.message), {
        askId,
        ms: elapsed(),
        phase: "provider",
      });
    }
    if (event.type === "done" || event.type === "error") sawTerminal = true;
  }

  // Exactly one terminal event leaves this function on every path: the loop
  // above only stops without a terminal `done`/`error` when the caller's
  // signal was aborted (session close), a deadline fired (the provider never
  // started or never finished), or the provider's stream simply ended
  // without ever yielding one of its own — the defect this task exists to
  // close.
  if (!sawTerminal) {
    if (signal.aborted) {
      log("warn", "ask.cancelled", { askId, ms: elapsed(), cause: cancelCause(signal) });
      yield { type: "cancelled" };
    } else if (timedOutKind !== null) {
      log("error", "ask.timeout", { askId, ms: elapsed(), kind: timedOutKind });
      yield { type: "error", message: ASK_TIMEOUT_MESSAGE };
    } else {
      log("error", "ask.failed", { askId, ms: elapsed(), phase: "no-terminal" });
      yield { type: "error", message: ASK_NO_TERMINAL_MESSAGE };
    }
  }

  // An ask the session close aborted mid-stream is a cancelled ask: step 4's
  // "no `ask` event is ever written" covers it exactly like a provider error.
  if (!sawError && finalText !== null && !signal.aborted) {
    // `question` above is what the *provider* received — for an
    // action-driven ask with no typed text, that's the action's own
    // instruction (e.g. `ASSIST_ME_INSTRUCTION`), a prompt-engineering
    // device, never something the person typed. The durable event records
    // what was actually asked instead: `request.question` unchanged, `null`
    // for "no text typed". What the model receives and what the log records
    // are two different things, and conflating them is exactly what made the
    // Answers tab and the thread's ask bubble have to duplicate this
    // instruction's text just to detect and hide it — the fix belongs here,
    // at the source, not in every renderer that reads the log.
    const sources: AskSources = {
      profile: policy.profileMaterial,
      transcript: policy.transcript,
      image: imageRef !== null,
    };

    // Written *before* the `ask` event is appended, so a reader can never see
    // an event whose `evidenceRef` points at nothing. A failed snapshot must
    // never cost the person their answer — it only costs the later
    // explanation its evidence, so this degrades to no `evidenceRef` rather
    // than surfacing an error here.
    let evidenceRef: string | undefined;
    const sessionDir = deps.getSessionDir();
    if (sessionDir) {
      try {
        await writeEvidence(sessionDir, {
          version: 1,
          askId,
          action,
          modelId: result.modelId,
          systemPrompt: assembled.stablePrefix,
          volatileSuffix: assembled.volatileSuffix,
          imageRef,
          toolResults,
          locale: deps.getLocale(),
        });
        evidenceRef = evidenceRefFor(askId);
      } catch (error) {
        logError("ask-session:evidence", error, { askId });
      }
    }

    await deps.eventLog.append({
      t: Date.now(),
      kind: "ask",
      askId,
      action,
      question: request.question,
      answer: finalText,
      ...(imageRef ? { imageRef } : {}),
      // `mode`, not `request.mode`: the default applied above is the boundary
      // the provider was actually held to, and the badge must report that,
      // not whether the caller happened to spell it out.
      mode,
      sources,
      ...(evidenceRef ? { evidenceRef } : {}),
    });
  }
}

const EVIDENCE_UNAVAILABLE = "The original answer's evidence is no longer available.";
const SCREENSHOT_UNAVAILABLE =
  "The original screenshot is no longer available, so this explanation cannot see what the original answer saw.";
const EXPLANATION_ALREADY_EXISTS = "This answer already has an explanation.";

/**
 * The `explain` action (spec 2026-09-11 §5.2): replays the exact prompt and
 * evidence a completed ask used, and asks the model to reason further about
 * an answer it already gave — it never regenerates or replaces that answer.
 * No new evidence snapshot is written here; `runAsk`'s snapshot is the only
 * one an explanation ever reads. Follows `runAsk`'s own streaming shape
 * (run-scoped abort controller, `withDeadlines`, exactly-one-terminal-event)
 * so a stalled provider cannot hang this path any more than it can that one.
 */
async function* runExplain(
  request: AskRequest,
  deps: AskSessionDeps,
  explanationId: string,
  signal: AbortSignal,
): AsyncGenerator<AskStreamEvent, void, unknown> {
  const elapsed = startTimer();
  const sessionDir = deps.getSessionDir();
  const parentAskId = request.parentAskId ?? "";
  const existingEvents = await deps.eventLog.readAll();
  const parent = existingEvents.find(
    (event): event is AskEvent => isAskEvent(event) && event.askId === parentAskId,
  );
  // Durable data, not just the renderer's row: nothing upstream of this
  // prevents a second explain request for the same parent from reaching
  // here, and the projection would silently last-win two `explanation`
  // events onto one row. Refused before any provider call, so a retried or
  // double-clicked explain never spends a token it cannot keep.
  const alreadyExplained = existingEvents.some(
    (event): event is ExplanationEvent =>
      isExplanationEvent(event) && event.parentAskId === parentAskId,
  );
  if (alreadyExplained) {
    log("warn", "explain.refused", { explanationId, parentAskId, reason: "already-explained" });
    yield { type: "error", message: EXPLANATION_ALREADY_EXISTS };
    return;
  }
  const snapshot =
    sessionDir && parent?.evidenceRef ? await readEvidence(sessionDir, parentAskId) : null;
  if (!parent || !snapshot) {
    yield { type: "error", message: EVIDENCE_UNAVAILABLE };
    return;
  }

  const profileDoc = await readProfileDocument(deps.profilesRoot, request.profileSlug);
  if (!profileDoc) {
    yield { type: "error", message: `No profile found at slug "${request.profileSlug}".` };
    return;
  }

  // The snapshot stores `imageRef`, not the image bytes: the file it points
  // at may be gone by the time an explanation is requested. Replaying the
  // prompt silently without its image would have the model reason about
  // something it can no longer see while sounding just as confident as if it
  // could — an explicit limitation is the only honest response here.
  // `imageRef` is not content-addressed, though: a file replaced at the same
  // path (not deleted, just overwritten) is read back and replayed as the
  // original, undetected — only the missing-file case below is caught.
  let imagePart: ProviderContentPart | null = null;
  if (snapshot.imageRef) {
    const dataUrl = await deps.readScreenshotAsDataUrl(snapshot.imageRef);
    imagePart = dataUrl ? parseDataUrl(dataUrl) : null;
    if (!imagePart) {
      yield { type: "error", message: SCREENSHOT_UNAVAILABLE };
      return;
    }
  }

  // Confidentiality must keep coming from the current profile — a profile
  // marked confidential since the original ask must not send anything to a
  // cloud provider. The model is the opposite: it must come from the
  // snapshot, or a profile's model change between the ask and the explain
  // would let a different model narrate an answer it never produced. Only
  // the fallback (an older snapshot with no recorded model) reaches for the
  // profile's current model.
  const explainModel = snapshot.modelId || profileDoc.model;
  const result = await deps.resolveProvider({
    slug: request.profileSlug,
    confidential: profileDoc.confidential,
    model: explainModel,
    // The replay never re-exposes profile material through a tool call — the
    // original evidence already carries every tool result the answer used,
    // baked into `snapshot.toolResults` below.
    notesTool: false,
  });
  if (!result.ok) {
    log("warn", "explain.refused", { explanationId, parentAskId, reason: result.reason });
    yield { type: "refused", reason: result.reason };
    return;
  }

  const originalContent: ProviderContentPart[] = [{ type: "text", text: snapshot.volatileSuffix }];
  if (imagePart) originalContent.push(imagePart);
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
      {
        role: "user",
        content: `${actionQuestion(EXPLAIN_INSTRUCTION, request.question)}${toolSection}`,
      },
    ],
  };

  log("info", "explain.started", {
    explanationId,
    parentAskId,
    model: result.modelId,
    snapshotModel: snapshot.modelId || null,
    reasoningMode: result.reasoningMode,
    hasImage: imagePart !== null,
  });

  let finalText: string | null = null;
  let sawError = false;
  let sawTerminal = false;
  let timedOutKind: DeadlineKind | null = null;
  let doneUsage: Extract<AskStreamEvent, { type: "done" }>["usage"] | undefined;

  // Same reasoning as `runAsk`'s own run controller: a deadline here must be
  // able to abort the provider's HTTP request without the caller's own
  // controller (the Explain button's future cancellation point) ever
  // learning a timeout, rather than a hang, is what ended the run.
  const runController = new AbortController();
  if (signal.aborted) runController.abort();
  else signal.addEventListener("abort", () => runController.abort(), { once: true });

  const deadlines = deps.deadlines ?? {
    firstChunkMs: ASK_FIRST_CHUNK_TIMEOUT_MS,
    overallMs: ASK_OVERALL_TIMEOUT_MS,
  };

  const stream = withDeadlines(result.port.sendToProvider(providerRequest, runController.signal), {
    firstChunkMs: deadlines.firstChunkMs,
    overallMs: deadlines.overallMs,
    onTimeout: (kind) => {
      timedOutKind = kind;
      runController.abort();
    },
    signal: runController.signal,
  });

  let sawFirstChunk = false;
  for await (const event of stream) {
    if (!sawFirstChunk) {
      sawFirstChunk = true;
      log("info", "explain.first_chunk", { explanationId, ms: elapsed() });
    }
    yield event;
    if (event.type === "done") {
      finalText = event.text;
      doneUsage = event.usage;
    }
    if (event.type === "error") {
      sawError = true;
      logError("ask-session:explain.failed", new Error(event.message), {
        explanationId,
        parentAskId,
        ms: elapsed(),
        phase: "provider",
      });
    }
    if (event.type === "done" || event.type === "error") sawTerminal = true;
  }

  // Exactly one terminal event leaves this generator on every path — see
  // `runAsk`'s identical block above for why the loop can end here with
  // neither `done` nor `error`: the caller's signal aborted, a deadline
  // fired, or the provider's own stream simply ended without a terminal
  // event of its own.
  if (!sawTerminal) {
    if (signal.aborted) {
      log("warn", "explain.cancelled", {
        explanationId,
        parentAskId,
        ms: elapsed(),
        cause: cancelCause(signal),
      });
      yield { type: "cancelled" };
    } else if (timedOutKind !== null) {
      log("error", "explain.timeout", {
        explanationId,
        parentAskId,
        ms: elapsed(),
        kind: timedOutKind,
      });
      yield { type: "error", message: ASK_TIMEOUT_MESSAGE };
    } else {
      log("error", "explain.failed", {
        explanationId,
        parentAskId,
        ms: elapsed(),
        phase: "no-terminal",
      });
      yield { type: "error", message: ASK_NO_TERMINAL_MESSAGE };
    }
    return;
  }

  if (!sawError && finalText !== null && !signal.aborted) {
    log("info", "explain.finished", {
      explanationId,
      parentAskId,
      ms: elapsed(),
      answerChars: finalText.length,
      inputTokens: doneUsage?.inputTokens ?? null,
      outputTokens: doneUsage?.outputTokens ?? null,
      totalTokens: doneUsage?.totalTokens ?? null,
      cachedTokens: doneUsage?.cachedTokens ?? null,
    });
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

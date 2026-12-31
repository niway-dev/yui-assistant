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
 *    the final text, never before it is known — and only then yield `done`
 *    (ADR-0033): the terminal follows the record, and once the provider has
 *    finished, a cancel no longer discards the answer. A failed write ends
 *    the run with a `save` error instead, never a `done` first.
 * 4. On failure/cancellation/refusal, no completed `ask` event is ever
 *    written. A run that ends without the provider's `done` after text was
 *    already shown writes that text as an `interrupted` row instead, before
 *    its terminal (ADR-0032): kept and labelled, never a completed answer.
 */

import { afterStartReply } from "./after-start-reply";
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
  AskInterruptionCause,
  AskSources,
  ExplanationEvent,
  SessionEvent,
} from "@invisible-assistant/overlay-core/session-context";
import { isAskEvent, isExplanationEvent } from "@invisible-assistant/overlay-core/session-context";
import type { SessionKind } from "@invisible-assistant/overlay-core/session-kind";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
  EXPLAIN_INSTRUCTION,
  SOLO_ASSIST_INSTRUCTION,
  actionQuestion,
  composeInstructions,
} from "@invisible-assistant/overlay-core/core-instructions";
import {
  BOUNDED_TRANSCRIPT_DEFAULTS,
  buildBoundedTranscript,
} from "@invisible-assistant/overlay-core/bounded-transcript";
import { latestRecapAt } from "@invisible-assistant/overlay-core/recap";
import { emptySessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import { effectiveAction, resolveSourcePolicy } from "@shared/source-policy";
import {
  ASK_SAVE_FAILED_MESSAGE,
  type AskPendingDecision,
  type AskRequest,
  type AskStreamEvent,
} from "@shared/types/ask";
import { FREE_SESSIONS_REFUSAL_MESSAGES } from "@shared/types";
import type { CaptureCutoff } from "@shared/types/transcription";
import type {
  FreeSessionsCheckResult,
  FreeSessionsGate,
  FreeSessionsSession,
} from "../free-sessions/free-sessions-service";
import { readSessionSpeakersAtDir } from "../session/session-speakers-store";
import { log, logError, startTimer } from "../observability/log";
import type { AskProviderResolver } from "../session/session-manager";
import {
  evidenceRefFor,
  readEvidence,
  writeEvidence,
  type AskEvidenceSnapshot,
} from "./evidence-store";
import { ASK_OVERALL_TIMEOUT_MS, EXPLAIN_FIRST_CHUNK_TIMEOUT_MS } from "./ask-deadlines";
import { runProviderStream } from "./provider-stream";
import { EMPTY_ANSWER_MESSAGE } from "./answer-messages";

/**
 * Spec §7: "Three seconds is the provisional automatic preparation limit, not
 * a mandatory delay and not the language-model answer timeout." Provisional
 * until the benchmark measures it — nothing here has been timed yet.
 */
export const ASK_PREPARATION_LIMIT_MS = 3_000;

/**
 * The terminal an Ask ends with when its completed row could not be written.
 * Plain English like `ASK_TIMEOUT_MESSAGE`; `ask.ipc.ts` matches it to write
 * no outcome row, since the log is what failed. Lives in `@shared/types/ask`
 * so the panel can read it too.
 */
export { ASK_SAVE_FAILED_MESSAGE } from "@shared/types/ask";

/** Explain refused for a row that is not a completed answer (ADR-0032 D3). */
export const EXPLAIN_NOT_AVAILABLE_MESSAGE = "Only a completed answer can be explained.";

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
  /** The running session's kind (ADR-0088); absent = `call`. Read at ask time. */
  getSessionKind?: () => SessionKind;
  /** The session this run belongs to, bound when it starts; absent in tests not about sessions. */
  session?: FreeSessionsSession | null;
  /** Free-sessions policy and ledger (ADR-0095); absent in tests that do not exercise it. */
  freeSessions?: Pick<FreeSessionsGate, "check">;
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

const ASK_NO_SESSION_MESSAGE = "Start a session before asking Yui.";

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
  // Top of every Ask, before the explain branch and before the pending-speech
  // wait: a refused session starts nothing and charges nothing.
  // With no session there is nothing to check or charge against, so nothing is asked either.
  if (deps.freeSessions && !deps.session) {
    await afterStartReply();
    yield { type: "error", message: ASK_NO_SESSION_MESSAGE };
    return;
  }
  const access = deps.freeSessions && deps.session ? deps.freeSessions.check(deps.session) : null;
  if (access && !access.ok) {
    log("warn", "ask.refused", { askId, reason: access.code });
    await afterStartReply();
    yield {
      type: "refused",
      reason: FREE_SESSIONS_REFUSAL_MESSAGES[access.code],
      code: access.code,
    };
    return;
  }

  const action = effectiveAction(request);
  // Read once, before the first await: a session that ends mid-ask must not
  // flip the instruction choice or the system prompt half way through.
  const sessionKind = deps.getSessionKind?.() ?? "call";

  if (action === "explain") {
    yield* runExplain(request, deps, askId, signal, access);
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
    yield { type: "error", message: ANALYZE_SCREEN_NEEDS_SCREENSHOT };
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
    yield { type: "error", message: noProfileMessage(request.profileSlug) };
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
      sessionKind,
    }),
    notes: [
      ...notes.map((note) => ({ title: note.filename, content: note.content })),
      ...(history.content.trim().length > 0
        ? [{ title: "History", content: history.content }]
        : []),
    ],
    checklist: checklist.items.map((item) => ({ id: item.id, text: item.text })),
  };

  // The checkpoint (this block's own point): once a manual Recap exists,
  // a live-call request sends its text plus only the speech after its
  // coverage, instead of the last fifteen minutes of raw transcript alone —
  // `buildBoundedTranscript` filters out any turn its own `checkpoint`
  // already covers (`bounded-transcript.ts`).
  //
  // `latestRecapAt`, not `latestRecap`: a request is frozen at its own
  // cutoff (spec §7), and `buildBoundedTranscript` already bounds the raw
  // turns by it below — a recap whose coverage ends *after* that cutoff
  // must be excluded from the checkpoint too, or its summary would smuggle
  // in speech past the request's own declared freeze point. An older
  // recap that still ends at or before the cutoff remains a perfectly good
  // checkpoint, which is why this selects the latest *qualifying* one
  // rather than dropping the checkpoint whenever the newest is too new.
  const recap =
    policy.transcript === "bounded" ? latestRecapAt(events, cutoff?.atEpochMs ?? null) : null;
  // Per-call speaker labels and merges (ADR-0096) live in the session's own
  // `speakers.json`; a read failure leaves the prompt with plain channel
  // labels instead of failing the ask.
  const dir = deps.getSessionDir();
  const speakers =
    policy.transcript === "bounded" && dir !== null
      ? await readSessionSpeakersAtDir(dir).catch(() => emptySessionSpeakers())
      : null;
  const boundedTranscript =
    policy.transcript === "bounded"
      ? buildBoundedTranscript(events, {
          ...BOUNDED_TRANSCRIPT_DEFAULTS,
          cutoffMs: cutoff?.atEpochMs ?? null,
          checkpoint: recap ? { text: recap.text, coverageEndMs: recap.coverageEndMs } : null,
          speakers,
        })
      : null;
  const transcript = boundedTranscript ? boundedTranscript.text : "(not included for this request)";

  // ADR-0088 decision 4: alone, Assist answers the person's own words.
  const question =
    action === "assist-me"
      ? actionQuestion(
          sessionKind === "solo" ? SOLO_ASSIST_INSTRUCTION : ASSIST_ME_INSTRUCTION,
          request.question,
        )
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
    reasoningEffort: result.effortFor?.("shortAnswer"),
    traceId: askId,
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

  // The provider's `done`, held until the row is written (ADR-0033).
  let providerDone: Extract<AskStreamEvent, { type: "done" }> | null = null;
  // Exactly the text yielded to the person so far — the deltas the renderer
  // applies — so an interrupted row stores what was on screen (spec I3).
  let shownText = "";
  let timedOut = false;

  const toolInputs = new Map<string, unknown>();
  const toolResults: AskEvidenceSnapshot["toolResults"] = [];
  // Set by `onNoProviderTerminal` right before `runProviderStream` yields its
  // own `cancelled`/timeout/no-terminal fallback — so the loop below can tell
  // that synthetic event apart from a genuine provider `error` and skip the
  // `ask-session:ask.failed` `logError` call it already made via that hook.
  let sawNoProviderTerminalFallback = false;
  // ADR-0032: the run ended before the provider finished, after text was
  // shown. Written through the Ask's own session log before the terminal
  // (ADR-0033); a failed write costs only the record, never the terminal.
  const appendInterrupted = async (
    cause: AskInterruptionCause,
    modelId: string | undefined,
  ): Promise<void> => {
    try {
      await deps.eventLog.append({
        t: Date.now(),
        kind: "ask",
        askId,
        action,
        question: request.question,
        answer: shownText,
        ...(modelId ? { modelId } : {}),
        outcome: { kind: "interrupted", phase: "answer", cause },
      });
      log("warn", "ask.interrupted", { askId, cause, answerChars: shownText.length });
    } catch (error) {
      logError("ask-session:ask.interrupted_save_failed", error, { askId });
    }
  };

  for await (const event of runProviderStream({
    reasoningMode: result.reasoningMode,
    port: result.port,
    providerRequest,
    signal,
    deadlines: deps.deadlines,
    onFirstChunk: () => log("info", "ask.first_chunk", { askId, ms: elapsed() }),
    onTimeout: (kind) => log("error", "ask.timeout", { askId, ms: elapsed(), kind }),
    onNoProviderTerminal: (reason) => {
      sawNoProviderTerminalFallback = true;
      if (reason === "timeout") timedOut = true;
      if (reason === "cancelled") {
        log("warn", "ask.cancelled", { askId, ms: elapsed(), cause: cancelCause(signal) });
      } else if (reason === "no-terminal") {
        log("error", "ask.failed", { askId, ms: elapsed(), phase: "no-terminal" });
      }
      // The "timeout" reason is already logged by `onTimeout` above, at the
      // moment the timer actually fired rather than after the loop drains.
    },
  })) {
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
    if (event.type === "done") {
      providerDone = event;
      log("info", "ask.finished", {
        askId,
        ms: elapsed(),
        answerChars: event.text.length,
        finishReason: event.finishReason,
        inputTokens: event.usage?.inputTokens ?? null,
        outputTokens: event.usage?.outputTokens ?? null,
        totalTokens: event.usage?.totalTokens ?? null,
        cachedTokens: event.usage?.cachedTokens ?? null,
        cacheWriteTokens: event.usage?.cacheWriteTokens ?? null,
        reasoningTokens: event.usage?.reasoningTokens ?? null,
        turns: event.usage?.turns ?? null,
      });
      // Only the first terminal counts: anything after it is dropped.
      break;
    }
    if (event.type === "error" && !sawNoProviderTerminalFallback) {
      logError("ask-session:ask.failed", new Error(event.message), {
        askId,
        ms: elapsed(),
        phase: "provider",
      });
    }
    if (event.type === "error" || event.type === "cancelled") {
      if (shownText.length > 0) {
        await appendInterrupted(
          event.type === "cancelled" ? cancelCause(signal) : timedOut ? "timeout" : "error",
          event.type === "error" ? event.model : undefined,
        );
      }
      yield event;
      return;
    }
    if (event.type === "text-delta") shownText += event.text;
    yield event;
  }

  // Past the provider's `done`, a cancel no longer discards the answer the
  // person already saw (ADR-0033 D3). The write goes through the log of the
  // session this Ask started in (`ask.ipc.ts` binds it), so a session-close
  // abort cannot redirect it into another session.
  // The last line against an empty answer, whatever the port (ADR-0034 D3):
  // it would be saved as a completed answer that never renders (spec F8).
  if (providerDone !== null && providerDone.text.trim().length === 0) {
    log("error", "ask.failed", { askId, ms: elapsed(), phase: "empty" });
    yield { type: "error", message: EMPTY_ANSWER_MESSAGE };
    return;
  }

  if (providerDone !== null) {
    const finalText = providerDone.text;
    // The model whose attempt produced the text, which can differ from the
    // requested one after a fallback (ADR-0034 D1).
    const answeredBy = providerDone.model;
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
          modelId: answeredBy,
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

    try {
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
        modelId: answeredBy,
        // Only when the chain fell back, so the panel can say which model was
        // asked for and which one answered (ADR-0034).
        ...(answeredBy !== result.modelId ? { requestedModelId: result.modelId } : {}),
        ...(providerDone.finishReason === "length" ? { finishReason: "length" as const } : {}),
      });
    } catch (error) {
      logError("ask-session:ask.save_failed", error, { askId });
      yield { type: "error", message: ASK_SAVE_FAILED_MESSAGE };
      return;
    }
    // After the answer is saved, before `done`: only a delivered answer counts.
    if (access?.ok) {
      try {
        access.charge();
      } catch (error) {
        logError("ask-session:free_sessions_charge", error, { askId });
      }
    }
    yield providerDone;
  }
}

/** Pre-provider failures `ask.ipc.ts` classifies as phase `request`; shared so a wording change cannot silently reclassify them. */
export const ANALYZE_SCREEN_NEEDS_SCREENSHOT = "Analyze screen needs a screenshot.";
export const NO_PROFILE_MESSAGE_PREFIX = "No profile found at slug";
function noProfileMessage(slug: string): string {
  return `${NO_PROFILE_MESSAGE_PREFIX} "${slug}".`;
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
  access: FreeSessionsCheckResult | null,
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
  // Only a completed answer can be explained: an interrupted or failed row
  // has no evidence and stops short (ADR-0032 D3), whatever the renderer shows.
  if (parent?.outcome !== undefined) {
    log("warn", "explain.refused", { explanationId, parentAskId, reason: "not-completed" });
    yield { type: "error", message: EXPLAIN_NOT_AVAILABLE_MESSAGE };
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
    yield { type: "error", message: noProfileMessage(request.profileSlug) };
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
    reasoningEffort: result.effortFor?.("explanation"),
    traceId: explanationId,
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
  let answeredBy: string | null = null;
  let sawError = false;
  let doneUsage: Extract<AskStreamEvent, { type: "done" }>["usage"] | undefined;
  // Set by `onNoProviderTerminal` right before `runProviderStream` yields its
  // own `cancelled`/timeout/no-terminal fallback — so the loop below can tell
  // that synthetic event apart from a genuine provider `error` and skip the
  // `ask-session:explain.failed` `logError` call it already made via that
  // hook.
  let sawNoProviderTerminalFallback = false;

  for await (const event of runProviderStream({
    reasoningMode: result.reasoningMode,
    port: result.port,
    providerRequest,
    signal,
    deadlines:
      deps.deadlines ??
      (result.reasoningMode === "local-llama"
        ? undefined
        : { firstChunkMs: EXPLAIN_FIRST_CHUNK_TIMEOUT_MS, overallMs: ASK_OVERALL_TIMEOUT_MS }),
    onFirstChunk: () => log("info", "explain.first_chunk", { explanationId, ms: elapsed() }),
    onTimeout: (kind) =>
      log("error", "explain.timeout", { explanationId, parentAskId, ms: elapsed(), kind }),
    onNoProviderTerminal: (reason) => {
      sawNoProviderTerminalFallback = true;
      if (reason === "cancelled") {
        log("warn", "explain.cancelled", {
          explanationId,
          parentAskId,
          ms: elapsed(),
          cause: cancelCause(signal),
        });
      } else if (reason === "no-terminal") {
        log("error", "explain.failed", {
          explanationId,
          parentAskId,
          ms: elapsed(),
          phase: "no-terminal",
        });
      }
      // The "timeout" reason is already logged by `onTimeout` above, at the
      // moment the timer actually fired rather than after the loop drains.
    },
  })) {
    // Explain yields `done` before it persists; a delivered explanation with
    // text counts before the person sees it.
    if (event.type === "done" && event.text.trim().length > 0 && access?.ok) {
      try {
        access.charge();
      } catch (error) {
        logError("ask-session:free_sessions_charge", error, { explanationId });
      }
    }
    yield event;
    if (event.type === "done") {
      finalText = event.text;
      answeredBy = event.model;
      doneUsage = event.usage;
    }
    if (event.type === "error" && !sawNoProviderTerminalFallback) {
      sawError = true;
      logError("ask-session:explain.failed", new Error(event.message), {
        explanationId,
        parentAskId,
        ms: elapsed(),
        phase: "provider",
      });
    }
  }

  // No terminal `done`/`error` ever reached the loop above: `cancelled`, a
  // timeout, or a no-terminal error was yielded by `runProviderStream` in
  // its place, and nothing below persists an explanation. This mirrors the
  // pre-extraction code's own explicit `return` on that path — a structural
  // exit, not a byproduct of `finalText` happening to still be `null` below.
  // Keep this `return` even though the `finalText !== null` check further
  // down would currently skip the same block on its own: that guard exists
  // for a different reason (no `done` was ever seen) and must not become the
  // only thing standing between a synthetic fallback and a persisted
  // explanation.
  if (!sawError && finalText === null) {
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
      cacheWriteTokens: doneUsage?.cacheWriteTokens ?? null,
      reasoningTokens: doneUsage?.reasoningTokens ?? null,
      turns: doneUsage?.turns ?? null,
    });
    await deps.eventLog.append({
      t: Date.now(),
      kind: "explanation",
      explanationId,
      parentAskId,
      text: finalText,
      modelId: answeredBy ?? result.modelId,
    });
  }
}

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
import type { AskSources, SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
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
import type { AskProviderResolver } from "../session/session-manager";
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
  const mode = request.mode ?? "context";
  const policy = resolveSourcePolicy(action, mode);

  if (action === "explain") {
    yield { type: "error", message: "Explain solution is not available yet." };
    return;
  }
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
        yield { type: "cancelled" };
        return;
      }
      if (outcome.pending === 0) break;
      yield {
        type: "context-incomplete",
        pendingSegments: outcome.pending,
        reason: outcome.reason ?? "Recent speech is still processing",
      };
      const decision = await deps.prepareContext.awaitDecision(askId, signal);
      if (decision === "cancel" || signal.aborted) {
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
    yield { type: "refused", reason: result.reason };
    return;
  }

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

  const transcript =
    policy.transcript === "bounded"
      ? buildBoundedTranscript(events, {
          ...BOUNDED_TRANSCRIPT_DEFAULTS,
          cutoffMs: cutoff?.atEpochMs ?? null,
        }).text
      : "(not included for this request)";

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
  if (imageRef) {
    const dataUrl = await deps.readScreenshotAsDataUrl(imageRef);
    const imagePart = dataUrl ? parseDataUrl(dataUrl) : null;
    if (imagePart) content.push(imagePart);
  }

  const providerRequest: ProviderRequest = {
    model: result.modelId,
    systemPrompt: assembled.stablePrefix,
    messages: [{ role: "user", content }],
  };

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

  for await (const event of stream) {
    yield event;
    if (event.type === "done") finalText = event.text;
    if (event.type === "error") sawError = true;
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
      yield { type: "cancelled" };
    } else if (timedOutKind !== null) {
      yield { type: "error", message: ASK_TIMEOUT_MESSAGE };
    } else {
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
    });
  }
}

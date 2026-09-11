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
import {
  isSpeechEvent,
  type SessionEvent,
} from "@invisible-assistant/overlay-core/session-context";
import type { AskPendingDecision, AskRequest, AskStreamEvent } from "@shared/types/ask";
import type { CaptureCutoff } from "@shared/types/transcription";
import type { AskProviderResolver } from "../session/session-manager";

/**
 * Spec §7: "Three seconds is the provisional automatic preparation limit, not
 * a mandatory delay and not the language-model answer timeout." Provisional
 * until the benchmark measures it — nothing here has been timed yet.
 */
export const ASK_PREPARATION_LIMIT_MS = 3_000;

/**
 * Stands in for `AskRequest.question` when nobody typed one — the
 * `askAboutTheCall` shortcut's own flow
 * (`docs/superpowers/specs/2026-09-07-ask-about-the-call-design.md`). The
 * second sentence is load-bearing: without it a model with no real question
 * in front of it invents a plausible one and answers that, which reads
 * exactly like a real answer instead of the honest "nothing was asked" it
 * should give. Exported so its own test can assert it verbatim rather than
 * retyping it.
 */
export const ASK_ABOUT_THE_CALL_INSTRUCTION =
  "Answer the most recent question directed at me in this conversation, using my material. " +
  "If nobody has asked me anything, say so in one line rather than inventing a question.";

/** A deliberately context-free prompt for the explicit general-chat mode.
 * No profile material is assembled alongside it, so this is a boundary in
 * data flow, not merely a request the model is asked to honour. */
export const GENERAL_CHAT_INSTRUCTIONS =
  "You are a concise, helpful general-purpose assistant. Answer the user's question using reasoning and general knowledge. You do not have access to their meeting, notes, checklist, transcript, or screen, so never claim otherwise. State uncertainty for facts that may have changed and do not pretend to have browsed the web.";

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
 * Spec §7: the transcript is the conversation captured up to the ask's own
 * activation. The filter is what makes that true of the *payload* and not only
 * of the barrier — a transcription that lands early for speech after the
 * cutoff is still speech after the cutoff, and never reaches the model.
 */
function buildTranscript(events: SessionEvent[], cutoffEpochMs: number | null): string {
  const lines = [...events]
    .sort((a, b) => a.t - b.t)
    .filter((event) => cutoffEpochMs === null || event.t <= cutoffEpochMs)
    .filter(isSpeechEvent)
    .filter((event) => !event.echo)
    .map((event) => `${event.speaker}: ${event.text}`);
  return lines.length > 0 ? lines.join("\n") : "(nothing captured yet in this session)";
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
  // `AskRequest.question` is `string | null`: the `askAboutTheCall` shortcut
  // asks with none typed at all, and the instruction stands in for it —
  // substituted here, before the barrier below, so a no-text ask waits on
  // exactly the same preparation a typed one does.
  const question = request.question ?? ASK_ABOUT_THE_CALL_INSTRUCTION;
  const mode = request.mode ?? "context";

  // Spec §7: a fixed barrier, a bounded wait, then the person decides. The
  // cutoff was frozen by the renderer at activation and travels through here
  // unchanged — later speech never extends the barrier, and a renewed wait
  // keeps the original cutoff rather than taking a fresh one.
  const cutoff = request.captureCutoff ?? null;
  if (mode === "context" && cutoff && deps.prepareContext) {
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
    // The boundary travels with the request: a general Ask must resolve to
    // a provider with no notes tool, or the model can read by tool call what
    // this function refused to assemble.
    sourceMode: mode,
  });

  if (!result.ok) {
    yield { type: "refused", reason: result.reason };
    return;
  }

  const [notes, history, checklist, events] =
    mode === "context"
      ? await Promise.all([
          listNotes(deps.profilesRoot, request.profileSlug),
          readHistory(deps.profilesRoot, request.profileSlug),
          readChecklist(deps.profilesRoot, request.profileSlug),
          deps.eventLog.readAll(),
        ])
      : ([[], { content: "" }, { items: [] }, [] as SessionEvent[]] as const);

  const stable: PayloadStableInput = {
    instructions: mode === "context" ? profileDoc.instructions : GENERAL_CHAT_INSTRUCTIONS,
    notes: [
      ...notes.map((note) => ({ title: note.filename, content: note.content })),
      ...(history.content.trim().length > 0
        ? [{ title: "History", content: history.content }]
        : []),
    ],
    checklist: checklist.items.map((item) => ({ id: item.id, text: item.text })),
  };

  const volatile: PayloadVolatileInput = {
    transcript:
      mode === "context"
        ? buildTranscript(events, cutoff?.atEpochMs ?? null)
        : "(not available in general chat mode)",
    image: request.imageRef ? { ref: request.imageRef } : null,
    question,
  };

  const assembled = assemblePayload(stable, volatile);

  const content: ProviderContentPart[] = [{ type: "text", text: assembled.volatileSuffix }];
  if (request.imageRef) {
    const dataUrl = await deps.readScreenshotAsDataUrl(request.imageRef);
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

  for await (const event of result.port.sendToProvider(providerRequest)) {
    yield event;
    if (event.type === "done") finalText = event.text;
    if (event.type === "error") sawError = true;
  }

  // An ask the session close aborted mid-stream is a cancelled ask: step 4's
  // "no `ask` event is ever written" covers it exactly like a provider error.
  if (!sawError && finalText !== null && !signal.aborted) {
    // `question` above is what the *provider* received — for a no-text ask,
    // that's `ASK_ABOUT_THE_CALL_INSTRUCTION`, a prompt-engineering device,
    // never something the person typed. The durable event records what was
    // actually asked instead: `request.question` unchanged, `null` for "asked
    // about the call". What the model receives and what the log records are
    // two different things, and conflating them is exactly what made the
    // Answers tab and the thread's ask bubble have to duplicate this
    // instruction's text just to detect and hide it — the fix belongs here,
    // at the source, not in every renderer that reads the log.
    await deps.eventLog.append({
      t: Date.now(),
      kind: "ask",
      question: request.question,
      answer: finalText,
      ...(request.imageRef ? { imageRef: request.imageRef } : {}),
      // `mode`, not `request.mode`: the default applied above is the boundary
      // the provider was actually held to, and the badge must report that,
      // not whether the caller happened to spell it out.
      mode,
    });
  }
}

/**
 * One call-recap run (ADR-0082): read a closed call, send it through the
 * provider port in one call or map-reduce (`call-recap.ts`'s plan), validate
 * the JSON, write `recaps/v<N>.json` and record the state on `session.json`.
 *
 * It mirrors `digest.ts`'s `runSessionDigest` on purpose, so the two behave
 * the same way at the edges: the attempt is counted on `session.json` before
 * the model is called (a crash leaves a mark the next launch picks up), three
 * failed attempts stop the automatic retries, a confidential refusal is
 * terminal, and a cancel because the app quit gives the attempt back. The
 * provider is resolved by the caller exactly like the digest's (the session's
 * own recorded answers, the profile's model, the confidential gate).
 */
import { scrubApiKeys } from "./api-key-scrub";
import {
  buildMapRecapPrompt,
  buildRecapMarkers,
  buildRecapSegments,
  buildReduceRecapPrompt,
  buildSingleRecapPrompt,
  CALL_RECAP_INSTRUCTIONS,
  CALL_RECAP_MAP_INSTRUCTIONS,
  CALL_RECAP_MAX_ATTEMPTS,
  CALL_RECAP_REDUCE_INSTRUCTIONS,
  groupWindowsByHour,
  parseRecapReply,
  planRecap,
  recapRetryMessage,
  type CallRecapEngine,
  type CallRecapFile,
  type CallRecapState,
  type RecapBody,
  type RecapChecklistContextItem,
  type RecapContext,
  type RecapSegment,
  type UnstructuredRecapBody,
} from "./call-recap";
import {
  callRecapStateOf,
  coveredParts,
  nextCallRecapVersion,
  writeCallRecapVersion,
} from "./call-recap-store";
import type { DigestProfileForProvider } from "./digest";
import { readProfileDocument } from "./profile";
import {
  collectProviderResponse,
  ProviderCancelledError,
  type ProviderMessage,
} from "./provider-port";
import type { ReasoningSessionResult } from "./reasoning-session";
import type { SessionSpeakers } from "./speakers";
import {
  readSessionEvents,
  readSessionMetadata,
  updateSessionMetadata,
  type SessionMetadata,
} from "./session-store";
import { withDeadlines, type DeadlineKind } from "./stream-deadlines";

/** Per model call, like the digest's (spec D10); a map-reduce run makes several calls. */
export const CALL_RECAP_FIRST_CHUNK_TIMEOUT_MS = 60_000;
export const CALL_RECAP_OVERALL_TIMEOUT_MS = 120_000;
export const CALL_RECAP_TIMEOUT_MESSAGE = "recap: the model did not respond in time.";
export const CALL_RECAP_CANCELLED_MESSAGE = "recap: cancelled before the model finished.";
export const CALL_RECAP_INTERRUPTED_MESSAGE = "recap: interrupted before it finished.";
export const CALL_RECAP_EMPTY_MESSAGE = "recap: the model returned an empty recap.";

export interface CallRecapProvider {
  provider: ReasoningSessionResult;
  /** Tier and vendor of the engine that will run; `modelId` is replaced by the model that answered. */
  engine: CallRecapEngine;
}

/** What the app keeps outside the event log: the review's edits, the checklist at close, the profile's notes. */
export interface CallRecapInput {
  /** `review.json` edits by segment key. */
  edits: Record<string, string>;
  checklist: RecapChecklistContextItem[];
  notes: { name: string; content: string }[];
  /** `speakers.json` sidecar for this session, when one exists. */
  speakers?: SessionSpeakers | null;
}

export interface RunCallRecapDeps {
  sessionsRoot: string;
  profilesRoot: string;
  resolveProvider: (
    sessionId: string,
    profile: DigestProfileForProvider,
  ) => Promise<CallRecapProvider>;
  loadInput: (sessionId: string, metadata: SessionMetadata) => Promise<CallRecapInput>;
  /** Aborted when the app quits; the attempt is refunded. */
  signal?: AbortSignal;
  deadlines?: { firstChunkMs: number; overallMs: number };
  now?: () => number;
  /** Evidence ids the model cited that do not exist (the `recap.evidence-dropped` log line). */
  onEvidenceDropped?: (count: number) => void;
}

export type CallRecapRunOutcome =
  | { kind: "complete"; version: number; structured: boolean; droppedEvidence: number }
  | { kind: "refused"; reason: string }
  | { kind: "error"; message: string }
  | { kind: "skipped"; reason: "not-found" | "not-pending" | "cap-reached" | "no-speech" };

/**
 * Runs one attempt for a call whose recap is `pending` (or `generating`, left
 * by a run a crash cut short; the caller guarantees nothing else is running
 * for this call). Anything else is skipped without a model call.
 */
export async function runCallRecap(
  sessionId: string,
  deps: RunCallRecapDeps,
): Promise<CallRecapRunOutcome> {
  const metadata = await readSessionMetadata(deps.sessionsRoot, sessionId);
  if (!metadata) return { kind: "skipped", reason: "not-found" };
  const before = callRecapStateOf(metadata);
  if (before.status !== "pending" && before.status !== "generating") {
    return { kind: "skipped", reason: "not-pending" };
  }
  if (before.attempts >= CALL_RECAP_MAX_ATTEMPTS) return { kind: "skipped", reason: "cap-reached" };

  const events = await readSessionEvents(deps.sessionsRoot, sessionId);
  if (buildRecapSegments(events).length === 0) {
    // Nothing was said: no recap to write and no attempt spent.
    await setState(deps, sessionId, (state) => ({
      latestVersion: state.latestVersion,
      status: "not-started",
      attempts: 0,
      ...(state.completedAt !== undefined ? { completedAt: state.completedAt } : {}),
    }));
    return { kind: "skipped", reason: "no-speech" };
  }

  // Counted before the model is called (D24), with the previous error
  // dropped: `generating` with no error is the honest state while it runs.
  await setState(deps, sessionId, (state) => ({
    latestVersion: state.latestVersion,
    status: "generating",
    attempts: state.attempts + 1,
    ...(state.completedAt !== undefined ? { completedAt: state.completedAt } : {}),
  }));

  const profile = await readProfileDocument(deps.profilesRoot, metadata.profileSlug);
  if (!profile) {
    const message = `recap: no profile found at slug ${JSON.stringify(metadata.profileSlug)}.`;
    await recordFailure(deps, sessionId, message);
    return { kind: "error", message };
  }

  let resolved: CallRecapProvider;
  try {
    resolved = await deps.resolveProvider(sessionId, {
      slug: metadata.profileSlug,
      // The session's own mark counts as much as the profile's current flag (ADR-0019).
      confidential: profile.confidential || metadata.confidential === true,
      model: profile.model,
    });
  } catch (error) {
    const message = scrubApiKeys(error instanceof Error ? error.message : String(error));
    await recordFailure(deps, sessionId, message);
    return { kind: "error", message };
  }
  const result = resolved.provider;
  if (!result.ok) {
    await setState(deps, sessionId, (state) => ({
      ...state,
      status: "refused",
      lastError: result.reason,
    }));
    return { kind: "refused", reason: result.reason };
  }

  const run = new AbortController();
  const onCallerAbort = (): void => run.abort();
  if (deps.signal?.aborted) run.abort();
  else deps.signal?.addEventListener("abort", onCallerAbort, { once: true });
  let timedOut: DeadlineKind | null = null;
  let answeredBy = resolved.engine.modelId;
  const deadlines = deps.deadlines ?? {
    firstChunkMs: CALL_RECAP_FIRST_CHUNK_TIMEOUT_MS,
    overallMs: CALL_RECAP_OVERALL_TIMEOUT_MS,
  };

  const callModel: RecapModelCall = async (systemPrompt, messages) => {
    const collected = await collectProviderResponse(
      withDeadlines(
        result.port.sendToProvider(
          {
            model: result.modelId,
            systemPrompt,
            messages,
            // Medium, like the digest: nobody reads it word by word.
            reasoningEffort: result.effortFor?.("digest"),
            traceId: sessionId,
          },
          run.signal,
        ),
        {
          ...deadlines,
          signal: run.signal,
          onTimeout: (kind) => {
            timedOut = kind;
            run.abort();
          },
        },
      ),
      { signal: run.signal },
    );
    answeredBy = collected.model || answeredBy;
    return collected.text;
  };

  let generated: GeneratedRecapBody;
  let segmentKeys: string[];
  let markerKeys: string[];
  try {
    const input = await deps.loadInput(sessionId, metadata);
    const segments = buildRecapSegments(events, input.edits, input.speakers);
    const markers = buildRecapMarkers(events);
    segmentKeys = segments.map((segment) => segment.key);
    markerKeys = markers.map((marker) => marker.key);
    generated = await generateCallRecapBody(
      callModel,
      segments,
      { checklist: input.checklist, notes: input.notes, markers },
      { local: result.reasoningMode === "local-llama" },
    );
  } catch (error) {
    const cancelled = error instanceof ProviderCancelledError;
    const message = cancelled
      ? timedOut !== null
        ? CALL_RECAP_TIMEOUT_MESSAGE
        : CALL_RECAP_CANCELLED_MESSAGE
      : scrubApiKeys(error instanceof Error ? error.message : String(error));
    // The app quitting is not a failure of the recap: give the attempt back.
    if (cancelled && timedOut === null) await refund(deps, sessionId, before);
    else await recordFailure(deps, sessionId, message);
    return { kind: "error", message };
  } finally {
    deps.signal?.removeEventListener("abort", onCallerAbort);
    run.abort();
  }

  if (generated.droppedEvidence > 0) deps.onEvidenceDropped?.(generated.droppedEvidence);

  const now = deps.now?.() ?? Date.now();
  const latest = await readSessionMetadata(deps.sessionsRoot, sessionId);
  const version = await nextCallRecapVersion(
    deps.sessionsRoot,
    sessionId,
    latest ? callRecapStateOf(latest) : before,
  );
  const file: CallRecapFile = {
    version,
    createdAt: now,
    engine: { tier: resolved.engine.tier, vendor: resolved.engine.vendor, modelId: answeredBy },
    coversParts: coveredParts(latest ?? metadata),
    segmentKeys,
    markerKeys,
    body: generated.body,
  };
  await writeCallRecapVersion(deps.sessionsRoot, sessionId, file);
  await setState(deps, sessionId, (state) => ({
    latestVersion: version,
    status: "complete",
    attempts: state.attempts,
    completedAt: now,
  }));
  return {
    kind: "complete",
    version,
    structured: !("unstructured" in generated.body),
    droppedEvidence: generated.droppedEvidence,
  };
}

// ---------------------------------------------------------------- the pipeline

/** One model call: the system prompt and the turns; resolves with the reply text. */
export type RecapModelCall = (systemPrompt: string, messages: ProviderMessage[]) => Promise<string>;

export interface GeneratedRecapBody {
  body: RecapBody | UnstructuredRecapBody;
  /** Evidence ids dropped from the final body (not from the partials). */
  droppedEvidence: number;
  /** Model calls made, retries included. */
  calls: number;
}

type JsonReply =
  | { ok: true; body: RecapBody; droppedEvidence: number; raw: string }
  | { ok: false; raw: string };

/**
 * The spec's pipeline: one call when the transcript fits, otherwise a map
 * step per window and a reduce (two levels above 4 h). Every step asks for
 * JSON; an invalid reply is retried once with the validation error, and a
 * final reply still invalid after that is kept as plain text.
 */
export async function generateCallRecapBody(
  call: RecapModelCall,
  segments: readonly RecapSegment[],
  context: RecapContext,
  options: { local: boolean },
): Promise<GeneratedRecapBody> {
  let calls = 0;
  const counted: RecapModelCall = (system, messages) => {
    calls += 1;
    return call(system, messages);
  };
  const plan = planRecap(segments, { local: options.local });

  let final: JsonReply;
  if (plan.kind === "single") {
    final = await askForJson(
      counted,
      CALL_RECAP_INSTRUCTIONS,
      buildSingleRecapPrompt(plan.segments, context),
      segments.length,
    );
  } else {
    const partials: { startT: number; text: string }[] = [];
    for (const [index, window] of plan.windows.entries()) {
      const reply = await askForJson(
        counted,
        CALL_RECAP_MAP_INSTRUCTIONS,
        buildMapRecapPrompt(window.segments, index, plan.windows.length, context),
        segments.length,
      );
      partials.push({ startT: window.startT, text: partialText(reply) });
    }
    let level = partials;
    if (plan.levels === 2) {
      const originT = segments[0]!.t;
      level = [];
      for (const group of groupWindowsByHour(partials, originT)) {
        if (group.length === 1) {
          level.push(group[0]!);
          continue;
        }
        const reply = await askForJson(
          counted,
          CALL_RECAP_REDUCE_INSTRUCTIONS,
          buildReduceRecapPrompt(
            group.map((partial) => partial.text),
            { ...context, notes: [] },
          ),
          segments.length,
        );
        level.push({ startT: group[0]!.startT, text: partialText(reply) });
      }
    }
    final = await askForJson(
      counted,
      CALL_RECAP_REDUCE_INSTRUCTIONS,
      buildReduceRecapPrompt(
        level.map((partial) => partial.text),
        context,
      ),
      segments.length,
    );
  }

  if (final.ok) return { body: final.body, droppedEvidence: final.droppedEvidence, calls };
  const text = final.raw.trim();
  if (text.length === 0) throw new Error(CALL_RECAP_EMPTY_MESSAGE);
  return { body: { unstructured: text }, droppedEvidence: 0, calls };
}

function partialText(reply: JsonReply): string {
  if (!reply.ok) return reply.raw.trim();
  const { body } = reply;
  // The reduce prompt re-parses these partials through `RecapBodySchema`, which
  // expects the model's snake_case `owner_label`; the stored body uses
  // `ownerLabel`. Serialize back to the snake_case shape so it is not stripped.
  const toModelItem = <T extends { ownerLabel?: string }>(item: T): Record<string, unknown> => {
    const { ownerLabel, ...rest } = item;
    return ownerLabel === undefined ? rest : { ...rest, owner_label: ownerLabel };
  };
  return JSON.stringify({
    ...body,
    open_items: body.open_items.map(toModelItem),
    action_items: body.action_items.map(toModelItem),
  });
}

async function askForJson(
  call: RecapModelCall,
  systemPrompt: string,
  prompt: string,
  segmentCount: number,
): Promise<JsonReply> {
  const first = await call(systemPrompt, [{ role: "user", content: prompt }]);
  const parsed = parseRecapReply(first, segmentCount);
  if (parsed.ok) return { ...parsed, raw: first };
  const second = await call(systemPrompt, [
    { role: "user", content: prompt },
    { role: "assistant", content: first },
    { role: "user", content: recapRetryMessage(parsed.error) },
  ]);
  const retried = parseRecapReply(second, segmentCount);
  if (retried.ok) return { ...retried, raw: second };
  // Keep whichever reply has text; the second one is the model's last word.
  return { ok: false, raw: second.trim().length > 0 ? second : first };
}

// ---------------------------------------------------------------- state

async function setState(
  deps: Pick<RunCallRecapDeps, "sessionsRoot">,
  sessionId: string,
  mutate: (state: CallRecapState) => CallRecapState,
): Promise<void> {
  await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
    ...current,
    recap: mutate(callRecapStateOf(current)),
  }));
}

/** Below the cap the mark stays `pending` with the error; at the cap it goes `failed`. */
async function recordFailure(
  deps: RunCallRecapDeps,
  sessionId: string,
  message: string,
): Promise<void> {
  await setState(deps, sessionId, (state) => ({
    ...state,
    status: state.attempts >= CALL_RECAP_MAX_ATTEMPTS ? "failed" : "pending",
    lastError: message,
  }));
}

/** The mark goes back to what it was before the attempt; the counter is decremented from the live value. */
async function refund(
  deps: RunCallRecapDeps,
  sessionId: string,
  before: CallRecapState,
): Promise<void> {
  await setState(deps, sessionId, (state) => ({
    latestVersion: state.latestVersion,
    status: before.status === "generating" ? "pending" : before.status,
    attempts: Math.max(0, state.attempts - 1),
    ...(before.lastError !== undefined ? { lastError: before.lastError } : {}),
    ...(state.completedAt !== undefined ? { completedAt: state.completedAt } : {}),
  }));
}

/** At close (and from a regenerate): a fresh cycle, the newest version kept. */
export async function markCallRecapPending(
  sessionsRoot: string,
  sessionId: string,
  options: { resetAttempts: boolean },
): Promise<CallRecapState> {
  const next = await updateSessionMetadata(sessionsRoot, sessionId, (current) => {
    const state = callRecapStateOf(current);
    return {
      ...current,
      recap: {
        latestVersion: state.latestVersion,
        status: "pending",
        attempts: options.resetAttempts ? 0 : state.attempts,
        ...(state.completedAt !== undefined ? { completedAt: state.completedAt } : {}),
      },
    };
  });
  return callRecapStateOf(next);
}

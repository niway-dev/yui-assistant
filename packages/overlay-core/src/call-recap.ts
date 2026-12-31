/**
 * The call recap (spec `docs/specs/2026-10-24-call-audio-replay-and-recaps.md`,
 * "Recaps"; ADR-0082): a structured artifact generated after a call closes,
 * beside the digest. Every point cites the transcript segments it is based
 * on, so the Call replay can seek to the exact second.
 *
 * This module is the pure half: the file contract and its Zod schema, the
 * model input (numbered transcript lines plus context), the size-based
 * pipeline plan (one call, or map-reduce over windows), and parsing the
 * model's JSON back with evidence ids checked. The run that calls a provider
 * and writes files is `call-recap-run.ts`; the files are `call-recap-store.ts`.
 *
 * Not to be confused with `recap.ts`, the in-call running recap an Ask
 * produces (spec 2026-09-11 §7). That one is a session event; this one is a
 * file per version under `sessions/<id>/recaps/`.
 *
 * ## Evidence ids
 *
 * A speech event has no id. The model sees each line as `[n] ME: text`,
 * where `n` is 1-based into the recap's own `segmentKeys` array, and
 * `segmentKeys[n - 1]` is the segment's `speechSegmentKey` (`<t>:<speaker>`)
 * into the event log. So evidence resolves to a segment and a time even
 * after a later part appends events, and the numbers the model sees stay
 * small. Questions asked to Yui work the same way: `[Q n]` is 1-based into
 * `markerKeys`, whose entries are the ask event's `t` as a string.
 */
import { z } from "zod";
import type { AskEvent, SessionEvent, SpeechEvent } from "./session-context";
import { resolveSessionSpeakers, type ResolvedVoice, type SessionSpeakers } from "./speakers";

// ---------------------------------------------------------------- state on session.json

/**
 * `not-started`: no recap was asked for (the call is open, had no speech, or
 * was recorded before recaps existed; absent on old sessions means this).
 * `pending`: marked at close, before any model call, or left by a failed
 * attempt below the cap. `generating`: an attempt is running (a crash leaves
 * it; the next launch treats it as `pending`). `complete`: `latestVersion`
 * is on disk. `failed`: the attempt cap was reached. `refused`: the
 * confidential gate refused the engine (no local model).
 */
export const CALL_RECAP_STATUSES = [
  "not-started",
  "pending",
  "generating",
  "complete",
  "failed",
  "refused",
] as const;
export type CallRecapStatus = (typeof CALL_RECAP_STATUSES)[number];

export interface CallRecapState {
  /** The newest version on disk; 0 when none was ever written. */
  latestVersion: number;
  status: CallRecapStatus;
  /** Attempts started in this cycle; a regenerate starts a fresh cycle at 0. */
  attempts: number;
  lastError?: string;
  completedAt?: number;
}

/** Like the digest (D24): one broken call cannot retry on every launch for ever. */
export const CALL_RECAP_MAX_ATTEMPTS = 3;

export function initialCallRecapState(): CallRecapState {
  return { latestVersion: 0, status: "not-started", attempts: 0 };
}

// ---------------------------------------------------------------- the file

export const RECAP_OWNERS = ["me", "them"] as const;
export type RecapOwner = (typeof RECAP_OWNERS)[number];
export const RECAP_CHECKLIST_STATUSES = ["done", "open", "skipped"] as const;
export type RecapChecklistStatus = (typeof RECAP_CHECKLIST_STATUSES)[number];

/** 1-based ids into `segmentKeys`, as stored. */
const evidenceSchema = z.array(z.number().int());
/** As a model writes them: a number now and then comes back as a string, or not whole; `parseRecapReply` sorts them out. */
const replyEvidenceSchema = z.array(z.union([z.number(), z.string()]));
const ownerSchema = z.enum(RECAP_OWNERS);
const optionalText = z.string().nullish();

export const RecapBodySchema = z.object({
  summary: z.string(),
  decisions: z
    .array(z.object({ text: z.string(), evidence: replyEvidenceSchema.default([]) }))
    .default([]),
  open_items: z
    .array(
      z.object({
        text: z.string(),
        owner: ownerSchema.nullish(),
        owner_label: optionalText,
        evidence: replyEvidenceSchema.default([]),
      }),
    )
    .default([]),
  action_items: z
    .array(
      z.object({
        text: z.string(),
        owner: ownerSchema.nullish(),
        owner_label: optionalText,
        due: optionalText,
        evidence: replyEvidenceSchema.default([]),
      }),
    )
    .default([]),
  questions_asked_to_yui: z
    .array(
      z.object({
        marker_id: z.number().int(),
        question: z.string(),
        answered: z.boolean(),
      }),
    )
    .default([]),
  checklist: z
    .array(
      z.object({
        item: z.string(),
        status: z.enum(RECAP_CHECKLIST_STATUSES),
        evidence: replyEvidenceSchema.nullish(),
      }),
    )
    .default([]),
});

export interface RecapDecision {
  text: string;
  evidence: number[];
}
export interface RecapOpenItem {
  text: string;
  owner?: RecapOwner;
  ownerLabel?: string;
  evidence: number[];
}
export interface RecapActionItem {
  text: string;
  owner?: RecapOwner;
  ownerLabel?: string;
  due?: string;
  evidence: number[];
}
export interface RecapQuestion {
  /** 1-based into `markerKeys`. */
  marker_id: number;
  question: string;
  answered: boolean;
}
export interface RecapChecklistEntry {
  item: string;
  status: RecapChecklistStatus;
  evidence?: number[];
}

/** The spec's structured output (`recaps.body`), after normalisation. */
export interface RecapBody {
  summary: string;
  decisions: RecapDecision[];
  open_items: RecapOpenItem[];
  action_items: RecapActionItem[];
  questions_asked_to_yui: RecapQuestion[];
  checklist: RecapChecklistEntry[];
}

/** What the model returned when it never produced valid JSON (spec: "stores plain text marked unstructured"). */
export interface UnstructuredRecapBody {
  unstructured: string;
}

export interface CallRecapEngine {
  /** `CLOUD` / `LOCAL` / `BYOK` (`AnswerTier`). */
  tier: string;
  /** `YUI` / `GEMINI` / `OPENAI` / `ANTHROPIC` / `LLAMA_CPP` (`AnswerVendor`). */
  vendor: string;
  /** The model that produced the final step (after any fallback). */
  modelId: string;
}

/** `sessions/<id>/recaps/v<version>.json`. */
export interface CallRecapFile {
  version: number;
  createdAt: number;
  engine: CallRecapEngine;
  /** The call parts this version covers; `[0]` for a call without parts (before phase 4). */
  coversParts: number[];
  /** `segmentKeys[i - 1]` is the `speechSegmentKey` of evidence id `i`. */
  segmentKeys: string[];
  /** `markerKeys[i - 1]` is the ask event's `t` (as a string) of `marker_id` `i`. */
  markerKeys: string[];
  body: RecapBody | UnstructuredRecapBody;
}

export function isUnstructuredRecap(body: CallRecapFile["body"]): body is UnstructuredRecapBody {
  return typeof (body as UnstructuredRecapBody).unstructured === "string";
}

const recapBodyFileSchema = z.object({
  summary: z.string(),
  decisions: z.array(z.object({ text: z.string(), evidence: evidenceSchema })),
  open_items: z.array(
    z.object({
      text: z.string(),
      owner: ownerSchema.optional(),
      ownerLabel: z.string().optional(),
      evidence: evidenceSchema,
    }),
  ),
  action_items: z.array(
    z.object({
      text: z.string(),
      owner: ownerSchema.optional(),
      ownerLabel: z.string().optional(),
      due: z.string().optional(),
      evidence: evidenceSchema,
    }),
  ),
  questions_asked_to_yui: z.array(
    z.object({ marker_id: z.number().int(), question: z.string(), answered: z.boolean() }),
  ),
  checklist: z.array(
    z.object({
      item: z.string(),
      status: z.enum(RECAP_CHECKLIST_STATUSES),
      evidence: evidenceSchema.optional(),
    }),
  ),
});

/** The stored file, validated on read (a hand-edited or torn file reads as missing). */
export const CallRecapFileSchema = z.object({
  version: z.number().int().positive(),
  createdAt: z.number(),
  engine: z.object({ tier: z.string(), vendor: z.string(), modelId: z.string() }),
  coversParts: z.array(z.number().int()),
  segmentKeys: z.array(z.string()),
  markerKeys: z.array(z.string()).default([]),
  body: z.union([recapBodyFileSchema, z.object({ unstructured: z.string() })]),
});

// ---------------------------------------------------------------- model input

export interface RecapSegment {
  /** 1-based; the number the model cites. */
  id: number;
  /** `speechSegmentKey`: `<t>:<speaker>`. */
  key: string;
  speaker: "me" | "them";
  /** Resolved speaker label for the prompt: custom name, `THEM · Speaker N`, or `ME`/`THEM`. */
  speakerLabel?: string;
  /** The person's correction (`review.json`) when there is one. */
  text: string;
  /** Epoch ms (the event's `t`). */
  t: number;
}

export interface RecapMarker {
  /** 1-based; the `marker_id` the model returns. */
  id: number;
  /** The ask event's `t`, as a string. */
  key: string;
  /** `null` = asked about the call, with no typed question. */
  question: string | null;
  answered: boolean;
  t: number;
}

/** Same as `apps/desktop`'s `speechSegmentKey`: a speech event's onset and speaker identify it in one session. */
export function recapSegmentKey(event: { t: number; speaker: "me" | "them" }): string {
  return `${event.t}:${event.speaker}`;
}

function formatRecapSpeakerLabel(voice: ResolvedVoice): string {
  if (voice.customName !== null) return voice.customName;
  const channel = voice.channel === "me" ? "ME" : "THEM";
  if (voice.speakerNumber !== null) return `${channel} · Speaker ${voice.speakerNumber}`;
  return channel;
}

/**
 * Speech in time order, echo-flagged turns left out (D23: they are the other
 * side's voice heard through the mic), each with the person's edit applied.
 * A segment whose text is empty after the edit is left out too: there is
 * nothing to cite.
 */
export function buildRecapSegments(
  events: readonly SessionEvent[],
  edits: Readonly<Record<string, string>> = {},
  speakers?: SessionSpeakers | null,
): RecapSegment[] {
  const resolved = resolveSessionSpeakers(events, speakers);
  const speech = events
    .filter((event): event is SpeechEvent => event.kind === "speech" && !event.echo)
    .sort((a, b) => a.t - b.t || a.speaker.localeCompare(b.speaker));
  const segments: RecapSegment[] = [];
  for (const event of speech) {
    const key = recapSegmentKey(event);
    const text = (edits[key] ?? event.text).trim();
    if (text.length === 0) continue;
    const speakerLabel = formatRecapSpeakerLabel(resolved.voiceOf(event));
    segments.push({
      id: segments.length + 1,
      key,
      speaker: event.speaker,
      speakerLabel,
      text,
      t: event.t,
    });
  }
  return segments;
}

/** Every ask Yui answered or tried to answer, in time order. A failed attempt counts as unanswered. */
export function buildRecapMarkers(events: readonly SessionEvent[]): RecapMarker[] {
  return events
    .filter((event): event is AskEvent => event.kind === "ask")
    .sort((a, b) => a.t - b.t)
    .map((event, index) => ({
      id: index + 1,
      key: String(event.t),
      question: event.question,
      answered:
        event.answer.trim().length > 0 &&
        (event.outcome === undefined || event.outcome.kind === "interrupted"),
      t: event.t,
    }));
}

export function formatRecapLine(segment: RecapSegment): string {
  const label = segment.speakerLabel ?? (segment.speaker === "me" ? "ME" : "THEM");
  return `[${segment.id}] ${label}: ${segment.text}`;
}

/** The spec's estimate: characters / 4. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface RecapChecklistContextItem {
  text: string;
  done: boolean;
}

export interface RecapContext {
  /** The session's checklist as it stood at close. */
  checklist: readonly RecapChecklistContextItem[];
  /** The profile's notes, already capped by the caller. */
  notes: readonly { name: string; content: string }[];
  markers: readonly RecapMarker[];
}

/** Notes are context, not the call: past this many characters the rest is cut. */
export const RECAP_NOTES_MAX_CHARS = 6_000;

export function renderRecapContext(context: RecapContext, withNotes: boolean): string {
  const sections: string[] = [];
  if (context.checklist.length > 0) {
    sections.push(
      `### Checklist at the end of the call\n${context.checklist
        .map((item) => `- [${item.done ? "x" : " "}] ${item.text}`)
        .join("\n")}`,
    );
  }
  if (context.markers.length > 0) {
    sections.push(
      `### What the person needed to know (questions asked to Yui)\n${context.markers
        .map(
          (marker) =>
            `[Q${marker.id}] ${marker.question ?? "(asked about the call, no typed question)"} — ${
              marker.answered ? "answered" : "not answered"
            }`,
        )
        .join("\n")}`,
    );
  }
  if (withNotes && context.notes.length > 0) {
    let budget = RECAP_NOTES_MAX_CHARS;
    const notes: string[] = [];
    for (const note of context.notes) {
      if (budget <= 0) break;
      const content = note.content.trim().slice(0, budget);
      budget -= content.length;
      if (content.length > 0) notes.push(`#### ${note.name}\n${content}`);
    }
    if (notes.length > 0) sections.push(`### Profile notes\n${notes.join("\n\n")}`);
  }
  return sections.length > 0 ? `## Context\n${sections.join("\n\n")}` : "";
}

const RECAP_JSON_SHAPE = `{
  "summary": "3 to 5 sentences",
  "decisions": [{ "text": "...", "evidence": [12, 14] }],
  "open_items": [{ "text": "...", "owner": "me" or "them" (leave out when unclear), "owner_label": "speaker label from the transcript" (optional), "evidence": [20] }],
  "action_items": [{ "text": "...", "owner": "me" or "them" (optional), "owner_label": "speaker label from the transcript" (optional), "due": "as said, e.g. Friday" (optional), "evidence": [31] }],
  "questions_asked_to_yui": [{ "marker_id": 1, "question": "...", "answered": true }],
  "checklist": [{ "item": "...", "status": "done" or "open" or "skipped", "evidence": [8] }]
}`;

const RECAP_RULES = `Rules:
- Reply with one JSON object and nothing else: no prose, no code fences.
- "evidence" lists the bracketed numbers of the transcript lines a point is based on. Cite only numbers that appear in the input. Every decision needs at least one.
- Transcript lines are labelled ME or THEM (the microphone channels: the person using the app and everyone else on the call), or with a resolved speaker label naming a voice on either channel, such as a participant's name or a numbered label like THEM · Speaker N. Use those labels as written; never invent participant names, and say "Speaker 1" when the transcript names nobody.
- When a transcript line labels a named speaker, also set "owner_label" on an open or action item owned by them to that exact label; leave it out otherwise. Keep "owner" as "me" or "them".
- Write only what was actually said. Do not infer or invent.
- Use [] for a section with nothing to report.
- Write in the language of the conversation.`;

export const CALL_RECAP_INSTRUCTIONS = `You write the recap of one recorded call for the person who was on it.

Return this JSON shape:
${RECAP_JSON_SHAPE}

"questions_asked_to_yui" lists the [Q n] questions from the context, with marker_id = n. "checklist" lists the checklist items from the context with their status at the end of the call.

${RECAP_RULES}`;

export const CALL_RECAP_MAP_INSTRUCTIONS = `You write a partial recap of one stretch of a longer recorded call. Another step merges the partial recaps, so keep every evidence number exactly as cited.

Return this JSON shape, covering only this stretch:
${RECAP_JSON_SHAPE}

"summary" is 1 to 3 sentences about this stretch. List a checklist item only when this stretch says something about it.

${RECAP_RULES}`;

export const CALL_RECAP_REDUCE_INSTRUCTIONS = `You merge partial recaps of consecutive stretches of one recorded call into one recap. The stretches overlap a little, so the same point can appear twice: keep it once and join its evidence.

Return this JSON shape:
${RECAP_JSON_SHAPE}

Keep every evidence number exactly as the partial recaps cite it; never renumber. "questions_asked_to_yui" lists the [Q n] questions from the context, with marker_id = n. "checklist" lists the checklist items from the context with their status at the end of the call.

${RECAP_RULES}`;

export function buildSingleRecapPrompt(
  segments: readonly RecapSegment[],
  context: RecapContext,
): string {
  return joinBlocks([
    renderRecapContext(context, true),
    `## Transcript\n${segments.map(formatRecapLine).join("\n")}`,
  ]);
}

export function buildMapRecapPrompt(
  window: readonly RecapSegment[],
  index: number,
  count: number,
  context: RecapContext,
): string {
  return joinBlocks([
    renderRecapContext({ ...context, markers: [] }, false),
    `## Transcript, stretch ${index + 1} of ${count}\n${window.map(formatRecapLine).join("\n")}`,
  ]);
}

export function buildReduceRecapPrompt(partials: readonly string[], context: RecapContext): string {
  return joinBlocks([
    renderRecapContext(context, true),
    `## Partial recaps, in order\n${partials
      .map((partial, index) => `### Stretch ${index + 1}\n${partial}`)
      .join("\n\n")}`,
  ]);
}

function joinBlocks(blocks: readonly string[]): string {
  return blocks.filter((block) => block.length > 0).join("\n\n");
}

// ---------------------------------------------------------------- pipeline by size

/** Spec: up to ~25 min (≈ 4k tokens) is one model call. */
export const RECAP_SINGLE_CALL_MAX_TOKENS = 4_000;
/** Spec: with a local model each window is limited to ~3k input tokens. */
export const RECAP_LOCAL_WINDOW_MAX_TOKENS = 3_000;
export const RECAP_WINDOW_MS = 15 * 60_000;
export const RECAP_WINDOW_OVERLAP_MS = 2 * 60_000;
/** Above this span the reduction runs in two levels: per hour, then global. */
export const RECAP_TWO_LEVEL_ABOVE_MS = 4 * 60 * 60_000;
export const RECAP_HOUR_MS = 60 * 60_000;

export interface RecapWindow {
  /** Epoch ms where the window starts (for grouping by hour). */
  startT: number;
  segments: RecapSegment[];
}

export type RecapPlan =
  | { kind: "single"; segments: RecapSegment[] }
  | { kind: "map-reduce"; windows: RecapWindow[]; levels: 1 | 2 };

export interface RecapPlanOptions {
  /** A local model: the single-call ceiling and each window are capped at {@link RECAP_LOCAL_WINDOW_MAX_TOKENS}. */
  local: boolean;
  singleCallMaxTokens?: number;
  windowMs?: number;
  overlapMs?: number;
  maxWindowTokens?: number;
}

function tokensOf(segments: readonly RecapSegment[]): number {
  return segments.reduce((sum, segment) => sum + estimateTokens(formatRecapLine(segment)) + 1, 0);
}

/**
 * The spec's "Pipeline by size": a transcript that fits one call is sent
 * whole; a longer one is cut into ~15 min windows overlapping by 2 min,
 * each summarised with its ids kept, then reduced (in two levels above 4 h).
 */
export function planRecap(segments: readonly RecapSegment[], options: RecapPlanOptions): RecapPlan {
  const localCap = options.local ? RECAP_LOCAL_WINDOW_MAX_TOKENS : Number.POSITIVE_INFINITY;
  const singleMax = Math.min(options.singleCallMaxTokens ?? RECAP_SINGLE_CALL_MAX_TOKENS, localCap);
  if (tokensOf(segments) <= singleMax) return { kind: "single", segments: [...segments] };
  const windows = planRecapWindows(segments, {
    windowMs: options.windowMs ?? RECAP_WINDOW_MS,
    overlapMs: options.overlapMs ?? RECAP_WINDOW_OVERLAP_MS,
    maxWindowTokens: Math.min(options.maxWindowTokens ?? Number.POSITIVE_INFINITY, localCap),
  });
  const first = segments[0]!.t;
  const last = segments[segments.length - 1]!.t;
  return { kind: "map-reduce", windows, levels: last - first > RECAP_TWO_LEVEL_ABOVE_MS ? 2 : 1 };
}

/**
 * Time windows of `windowMs`, each starting `windowMs - overlapMs` after the
 * previous one, so a point said across a boundary is whole in one of them.
 * An empty stretch (a long silence) is skipped, and a window over
 * `maxWindowTokens` is split into consecutive pieces under it.
 */
export function planRecapWindows(
  segments: readonly RecapSegment[],
  options: { windowMs: number; overlapMs: number; maxWindowTokens: number },
): RecapWindow[] {
  if (segments.length === 0) return [];
  const step = options.windowMs - options.overlapMs;
  if (step <= 0) throw new Error("call-recap: the window must be longer than its overlap.");
  const windows: RecapWindow[] = [];
  const last = segments[segments.length - 1]!.t;
  let start = segments[0]!.t;
  for (;;) {
    const end = start + options.windowMs;
    const inside = segments.filter((segment) => segment.t >= start && segment.t < end);
    if (inside.length > 0) {
      for (const piece of splitByTokens(inside, options.maxWindowTokens)) {
        windows.push({ startT: piece[0]!.t, segments: piece });
      }
    }
    if (end > last) break;
    const nextStart = start + step;
    // Jump over a silence instead of emitting empty windows across it.
    const next = segments.find((segment) => segment.t >= nextStart);
    if (!next) break;
    start = inside.length === 0 ? next.t : nextStart;
  }
  return windows;
}

function splitByTokens(segments: RecapSegment[], maxTokens: number): RecapSegment[][] {
  if (!Number.isFinite(maxTokens) || tokensOf(segments) <= maxTokens) return [segments];
  const pieces: RecapSegment[][] = [];
  let current: RecapSegment[] = [];
  let used = 0;
  for (const segment of segments) {
    const cost = estimateTokens(formatRecapLine(segment)) + 1;
    if (current.length > 0 && used + cost > maxTokens) {
      pieces.push(current);
      current = [];
      used = 0;
    }
    current.push(segment);
    used += cost;
  }
  if (current.length > 0) pieces.push(current);
  return pieces;
}

/** Windows grouped by the hour of the call they start in (the two-level reduction's first level). */
export function groupWindowsByHour<T extends { startT: number }>(
  windows: readonly T[],
  originT: number,
): T[][] {
  const groups = new Map<number, T[]>();
  for (const window of windows) {
    const hour = Math.floor((window.startT - originT) / RECAP_HOUR_MS);
    groups.set(hour, [...(groups.get(hour) ?? []), window]);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, group]) => group);
}

// ---------------------------------------------------------------- parsing the reply

export type ParsedRecap =
  | { ok: true; body: RecapBody; droppedEvidence: number }
  | { ok: false; error: string };

/** The JSON object in a reply: code fences and any prose around the outermost braces are ignored. */
export function extractJsonObject(raw: string): string | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return raw.slice(start, end + 1);
}

/**
 * Validates a model reply against {@link RecapBodySchema} and normalises it:
 * `null` owners and dues are dropped, and evidence ids outside
 * `1..segmentCount` (or not integers) are removed and counted. A point left
 * with no valid evidence is kept; the UI shows it without a chip (spec:
 * "shown anyway, but without a chip, and counts as a quality failure").
 */
export function parseRecapReply(raw: string, segmentCount: number): ParsedRecap {
  const json = extractJsonObject(raw);
  if (json === null) return { ok: false, error: "the reply has no JSON object" };
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    return {
      ok: false,
      error: `the reply is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    };
  }
  const parsed = RecapBodySchema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return { ok: false, error: `the JSON does not match the recap shape (${issues})` };
  }

  let dropped = 0;
  const keep = (ids: readonly (number | string)[] | null | undefined): number[] => {
    const valid: number[] = [];
    for (const raw of ids ?? []) {
      const id = typeof raw === "string" && /^\s*\d+\s*$/.test(raw) ? Number(raw) : raw;
      if (typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= segmentCount) {
        if (!valid.includes(id)) valid.push(id);
      } else dropped += 1;
    }
    return valid;
  };
  const owner = (value: RecapOwner | null | undefined) =>
    value === null || value === undefined ? {} : { owner: value };
  const ownerLabel = (value: string | null | undefined) =>
    value === null || value === undefined || value.trim().length === 0
      ? {}
      : { ownerLabel: value.trim() };
  const due = (value: string | null | undefined) =>
    value === null || value === undefined || value.trim().length === 0 ? {} : { due: value.trim() };

  const data = parsed.data;
  const body: RecapBody = {
    summary: data.summary.trim(),
    decisions: data.decisions.map((d) => ({ text: d.text, evidence: keep(d.evidence) })),
    open_items: data.open_items.map((o) => ({
      text: o.text,
      ...owner(o.owner),
      ...ownerLabel(o.owner_label),
      evidence: keep(o.evidence),
    })),
    action_items: data.action_items.map((a) => ({
      text: a.text,
      ...owner(a.owner),
      ...ownerLabel(a.owner_label),
      ...due(a.due),
      evidence: keep(a.evidence),
    })),
    questions_asked_to_yui: data.questions_asked_to_yui.map((q) => ({
      marker_id: q.marker_id,
      question: q.question,
      answered: q.answered,
    })),
    checklist: data.checklist.map((c) =>
      c.evidence === null || c.evidence === undefined
        ? { item: c.item, status: c.status }
        : { item: c.item, status: c.status, evidence: keep(c.evidence) },
    ),
  };
  return { ok: true, body, droppedEvidence: dropped };
}

/** The follow-up turn after an invalid reply (spec: "retries once"). */
export function recapRetryMessage(error: string): string {
  return `That reply could not be used: ${error}. Reply again with the JSON object only, in the shape described.`;
}

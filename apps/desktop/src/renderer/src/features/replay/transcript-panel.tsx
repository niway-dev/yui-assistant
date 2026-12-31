import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  ArrowDown,
  ChevronDown,
  CircleAlert,
  Flag,
  Pencil,
  Repeat,
  SpellCheck,
  Users,
} from "lucide-react";
import {
  formatSpeakerTextLabel,
  type CallAudioTrack,
  type ResolvedSessionSpeakers,
  type SessionSpeakers,
  type SpeakerTextCopy,
  type VoiceId,
} from "@shared/types";
import {
  displayText,
  formatClock,
  karaokeParts,
  needsReview,
  type ReplaySegment,
  type SuspectReason,
} from "./replay-transcript";
import styles from "./replay.module.css";
import { SpeakerPopover } from "./speaker-popover";

/** `${track}:unknown` isolates a multi-voice channel's rows that carry no voice. */
export type UnknownVoiceFilter = `${CallAudioTrack}:unknown`;
export type TranscriptFilter = "all" | "me" | "them" | "flagged" | VoiceId | UnknownVoiceFilter;

export function unknownVoiceFilter(track: CallAudioTrack): UnknownVoiceFilter {
  return `${track}:unknown`;
}

/** Above this many rows the list renders only what is on screen. */
export const VIRTUALIZE_ABOVE_ROWS = 300;
const ESTIMATED_ROW_PX = 56;
const ESTIMATED_HEADER_PX = 30;
const OVERSCAN_PX = 600;
/** jsdom and a not-yet-laid-out list report 0; assume a typical panel height. */
const FALLBACK_VIEWPORT_PX = 600;

type ListItem =
  | {
      kind: "header";
      key: string;
      track: CallAudioTrack;
      voiceId: VoiceId | null;
      speakerLabel: string;
      speakerColorIndex: number;
    }
  | { kind: "row"; key: string; segment: ReplaySegment }
  | { kind: "part"; key: string; label: string };

export interface TranscriptPanelProps {
  segments: readonly ReplaySegment[];
  activeKey: string | null;
  positionMs: number;
  playing: boolean;
  /** Whole minutes of the call, for the stats line. */
  minutes: number;
  /** Audio is available: rows seek and play, "Play this" is offered. */
  canPlay: boolean;
  /** Tracks the call did not capture: their filter chip is hidden. */
  missingTracks: readonly CallAudioTrack[];
  review: boolean;
  onReviewChange: (review: boolean) => void;
  filter: TranscriptFilter;
  onFilterChange: (filter: TranscriptFilter) => void;
  onPlayFrom: (segment: ReplaySegment) => void;
  onLoop: (segment: ReplaySegment) => void;
  onToggleFlag: (segment: ReplaySegment) => void;
  /** `null` restores the original text. */
  onSaveEdit: (segment: ReplaySegment, editedText: string | null) => void;
  /** Where each later part of a resumed call begins (ADR-0083): a divider row before its first line. */
  separators?: readonly { atMs: number; label: string }[];
  /** A segment to point at (a recap evidence chip): marked, and scrolled to each time `highlightNonce` changes. */
  highlightKey?: string | null;
  highlightNonce?: number;
  /** Resolved voices for this call: labels, filter pills and popovers (ADR-0096). */
  resolved: ResolvedSessionSpeakers;
  /** The call's `speakers.json`: taken voice numbers for `+ New speaker`. */
  speakers: SessionSpeakers;
  /** Recent speaker names from the same Thread and Profile. */
  speakerSuggestions?: readonly string[];
  /** Stage B speaker refinement is running. */
  refining?: boolean;
  /** A re-detect this page asked for is in flight: only this disables the control. */
  redetecting?: boolean;
  onRenameSpeaker: (voiceId: VoiceId, name: string | null) => void;
  onMergeSpeaker: (from: VoiceId, into: VoiceId) => void;
  onReassignSpeaker: (key: string, voiceId: VoiceId) => void;
  /** Asks main for Stage B re-detection; `null` = automatic Speaker count. */
  onRedetect?: (numSpeakersHint: number | null) => void;
}

function matches(segment: ReplaySegment, filter: TranscriptFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "flagged":
      return needsReview(segment);
    case "me":
    case "them":
      return segment.track === filter;
    case "me:unknown":
    case "them:unknown":
      return segment.voiceId === null && unknownVoiceFilter(segment.track) === filter;
    default:
      return segment.voiceId === filter;
  }
}

function itemsOf(
  segments: readonly ReplaySegment[],
  separators: readonly { atMs: number; label: string }[] = [],
): ListItem[] {
  const items: ListItem[] = [];
  let lastTurn: string | null = null;
  let nextSeparator = 0;
  for (const segment of segments) {
    while (
      nextSeparator < separators.length &&
      separators[nextSeparator]!.atMs <= segment.startMs
    ) {
      const separator = separators[nextSeparator]!;
      items.push({ kind: "part", key: `part-${separator.atMs}`, label: separator.label });
      lastTurn = null;
      nextSeparator += 1;
    }
    const turn = `${segment.track}:${segment.voiceId ?? "unknown"}`;
    if (turn !== lastTurn) {
      items.push({
        kind: "header",
        key: `turn-${segment.key}`,
        track: segment.track,
        voiceId: segment.voiceId,
        speakerLabel: segment.speakerLabel,
        speakerColorIndex: segment.speakerColorIndex,
      });
      lastTurn = turn;
    }
    items.push({ kind: "row", key: segment.key, segment });
  }
  return items;
}

/**
 * The replay's right-hand transcript: stats, Review, filters, and the rows
 * grouped by turn. The active row follows the playhead until the person
 * scrolls; then "Jump to now" brings it back. Long calls render only the
 * rows on screen (a measured-height window, no dependency).
 */
export function TranscriptPanel(props: TranscriptPanelProps) {
  const {
    segments,
    activeKey,
    playing,
    minutes,
    missingTracks,
    review,
    onReviewChange,
    filter,
    onFilterChange,
    resolved,
    refining = false,
    redetecting = false,
    canPlay,
    onRedetect,
  } = props;
  const t = useTranslations();

  const copy = useMemo<Partial<SpeakerTextCopy>>(
    () => ({
      me: t("replay.speakerMe"),
      them: t("replay.speakerThem"),
      numbered: (number: number) => t("speakers.numbered", { number }),
    }),
    [t],
  );
  const multiVoice =
    resolved.voicesByChannel.me.length > 1 || resolved.voicesByChannel.them.length > 1;

  const counts = useMemo(
    () => ({
      all: segments.length,
      me: segments.filter((segment) => segment.track === "me").length,
      them: segments.filter((segment) => segment.track === "them").length,
      flagged: segments.filter(needsReview).length,
    }),
    [segments],
  );
  const voiceCounts = useMemo(() => {
    const result = new Map<VoiceId, number>();
    for (const segment of segments) {
      if (segment.voiceId === null) continue;
      result.set(segment.voiceId, (result.get(segment.voiceId) ?? 0) + 1);
    }
    return result;
  }, [segments]);
  const shown = useMemo(
    () => segments.filter((segment) => matches(segment, filter)),
    [segments, filter],
  );
  const items = useMemo(() => itemsOf(shown, props.separators), [shown, props.separators]);

  const filters: { id: TranscriptFilter; label: string; count: number; colorIndex?: number }[] =
    multiVoice
      ? [
          { id: "all", label: t("speakers.filterAll"), count: counts.all },
          ...(["me", "them"] as const)
            .filter((track) => !(missingTracks as readonly string[]).includes(track))
            .flatMap((track) => {
              const voiceIds = resolved.voicesByChannel[track];
              if (voiceIds.length === 0) {
                // Legacy or unattributed channel in a multi-voice call: keep a channel pill.
                return counts[track] > 0
                  ? [
                      {
                        id: track as TranscriptFilter,
                        label: track === "me" ? t("replay.filterMe") : t("replay.filterThem"),
                        count: counts[track],
                      },
                    ]
                  : [];
              }
              const pills: {
                id: TranscriptFilter;
                label: string;
                count: number;
                colorIndex?: number;
              }[] = voiceIds.map((voiceId) => {
                const voice = resolved.resolveVoice(track, voiceId);
                return {
                  id: voiceId as TranscriptFilter,
                  label: formatSpeakerTextLabel(voice, copy),
                  count: voiceCounts.get(voiceId) ?? 0,
                  colorIndex: voice.colorIndex % 6,
                };
              });
              // Rows with no voice on this channel get their own pill, so the
              // pills still add up and those rows can be found to reassign.
              const unknownCount = segments.filter(
                (segment) => segment.track === track && segment.voiceId === null,
              ).length;
              if (unknownCount > 0) {
                pills.push({
                  id: unknownVoiceFilter(track),
                  label: t("speakers.filterUnknown", {
                    channel: track === "me" ? t("replay.filterMe") : t("replay.filterThem"),
                  }),
                  count: unknownCount,
                });
              }
              return pills;
            }),
          { id: "flagged", label: t("replay.filterFlagged"), count: counts.flagged },
        ]
      : [
          { id: "all", label: t("replay.filterAll"), count: counts.all },
          { id: "me", label: t("replay.filterMe"), count: counts.me },
          { id: "them", label: t("replay.filterThem"), count: counts.them },
          { id: "flagged", label: t("replay.filterFlagged"), count: counts.flagged },
        ];

  return (
    <aside className={styles.panel} aria-label={t("replay.transcriptLabel")}>
      <div className={styles.panelHead}>
        <div className={styles.panelStatsRow}>
          <span className={styles.panelStats}>
            {t("replay.stats", { minutes, segments: counts.all, flagged: counts.flagged })}
          </span>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.reviewToggle}
            aria-pressed={review}
            onClick={() => onReviewChange(!review)}
          >
            <SpellCheck size={13} aria-hidden="true" />
            {t("replay.review")}
          </button>
        </div>
        <div
          className={multiVoice ? `${styles.segmented} ${styles.speakerFilters}` : styles.segmented}
          role="group"
          aria-label={t("replay.filters")}
        >
          {filters
            .filter((chip) =>
              multiVoice ? true : !(missingTracks as readonly string[]).includes(chip.id),
            )
            .map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={styles.segment}
                aria-pressed={filter === chip.id}
                onClick={() => onFilterChange(chip.id)}
              >
                {chip.colorIndex !== undefined && (
                  <span
                    className={styles.filterDot}
                    data-speaker-color={chip.colorIndex}
                    aria-hidden="true"
                  />
                )}
                {chip.label}
                {chip.count > 0 && <span className={styles.segmentCount}>{chip.count}</span>}
              </button>
            ))}
        </div>
        {(refining || (canPlay && onRedetect)) && (
          <div className={styles.panelTools}>
            {refining && <span className={styles.refining}>{t("speakers.refining")}</span>}
            {canPlay && onRedetect && (
              <RedetectMenu onRedetect={onRedetect} disabled={redetecting} />
            )}
          </div>
        )}
      </div>

      <TranscriptList
        {...props}
        items={items}
        rowCount={shown.length}
        empty={
          shown.length === 0 ? (
            filter === "flagged" ? (
              <div className={styles.emptyState}>
                <p className={styles.emptyTitle}>{t("replay.flaggedEmptyTitle")}</p>
                <p className={styles.emptyBody}>{t("replay.flaggedEmptyBody")}</p>
              </div>
            ) : (
              <div className={styles.emptyState}>
                <p className={styles.emptyBody}>{t("replay.transcriptEmpty")}</p>
              </div>
            )
          ) : null
        }
        activeKey={activeKey}
        playing={playing}
      />
    </aside>
  );
}

/** "Re-detect speakers…": in-DOM menu (ADR-0073) with Auto and 2..8 speakers (ADR-0096). */
function RedetectMenu({
  onRedetect,
  disabled,
}: {
  onRedetect: (numSpeakersHint: number | null) => void;
  disabled: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (hint: number | null): void => {
    setOpen(false);
    onRedetect(hint);
  };

  return (
    <div className={styles.redetectRoot} ref={rootRef}>
      <button
        type="button"
        className={styles.redetectButton}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        {t("speakers.redetectAction")}
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.redetectMenu} role="menu" aria-label={t("speakers.redetectAction")}>
          <button
            type="button"
            role="menuitem"
            className={styles.redetectItem}
            onClick={() => choose(null)}
          >
            {t("speakers.redetectAuto")}
          </button>
          {[2, 3, 4, 5, 6, 7, 8].map((count) => (
            <button
              key={count}
              type="button"
              role="menuitem"
              className={styles.redetectItem}
              onClick={() => choose(count)}
            >
              {t("speakers.redetectCount", { count })}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TranscriptList({
  items,
  rowCount,
  empty,
  activeKey,
  playing,
  highlightKey = null,
  highlightNonce = 0,
  ...rowProps
}: TranscriptPanelProps & { items: ListItem[]; rowCount: number; empty: ReactNode }) {
  const t = useTranslations();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [popover, setPopover] = useState<
    | {
        kind: "rename";
        triggerKey: string;
        anchor: DOMRect;
        voiceId: VoiceId;
        currentName: string | null;
      }
    | { kind: "reassign"; triggerKey: string; anchor: DOMRect; segment: ReplaySegment }
    | null
  >(null);
  const closePopover = useCallback(() => setPopover(null), []);
  /** The scrollTop the list last set itself, so its own scroll event keeps a popover open. */
  const autoScrollTop = useRef<number | null>(null);

  const openRename = (
    event: ReactMouseEvent<HTMLButtonElement>,
    item: Extract<ListItem, { kind: "header" }>,
  ): void => {
    if (item.voiceId === null) return;
    const voice = rowProps.resolved.resolveVoice(item.track, item.voiceId);
    setPopover({
      kind: "rename",
      triggerKey: item.key,
      anchor: event.currentTarget.getBoundingClientRect(),
      voiceId: item.voiceId,
      currentName: voice.customName,
    });
  };
  const openReassign = (
    event: ReactMouseEvent<HTMLButtonElement>,
    segment: ReplaySegment,
    triggerKey: string,
  ): void => {
    setPopover({
      kind: "reassign",
      triggerKey,
      anchor: event.currentTarget.getBoundingClientRect(),
      segment,
    });
  };

  const virtual = rowCount > VIRTUALIZE_ABOVE_ROWS;
  const heights = useRef(new Map<string, number>());
  const [measureVersion, setMeasureVersion] = useState(0);
  const [viewport, setViewport] = useState({ top: 0, height: 0 });

  const offsets = useMemo(() => {
    const result: number[] = [];
    let at = 0;
    for (const item of items) {
      result.push(at);
      at +=
        heights.current.get(item.key) ??
        (item.kind === "row" ? ESTIMATED_ROW_PX : ESTIMATED_HEADER_PX);
    }
    result.push(at);
    return result;
    // `measureVersion` re-reads the measured heights.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, measureVersion]);

  let first = 0;
  let last = items.length;
  if (virtual) {
    const height = viewport.height || FALLBACK_VIEWPORT_PX;
    const from = viewport.top - OVERSCAN_PX;
    const to = viewport.top + height + OVERSCAN_PX;
    while (first < items.length && offsets[first + 1]! < from) first += 1;
    last = first;
    while (last < items.length && offsets[last]! <= to) last += 1;
  }

  const measure = useCallback(
    (key: string) => (element: HTMLLIElement | null) => {
      if (!virtual || !element) return;
      const height = element.offsetHeight;
      if (height > 0 && heights.current.get(key) !== height) {
        heights.current.set(key, height);
        setMeasureVersion((n) => n + 1);
      }
    },
    [virtual],
  );

  const onScroll = (): void => {
    const element = scrollerRef.current;
    // A fixed popover would detach from its trigger as the list moves, but the
    // list's own follow or highlight scroll must not close what the person is typing in.
    if (!element || element.scrollTop !== autoScrollTop.current) closePopover();
    if (element && virtual) setViewport({ top: element.scrollTop, height: element.clientHeight });
  };

  const scrollToKey = useCallback(
    (key: string | null) => {
      const element = scrollerRef.current;
      if (!element || !key) return;
      const index = items.findIndex((item) => item.key === key);
      if (index < 0) return;
      let top: number;
      if (virtual) top = offsets[index]!;
      else {
        const row = element.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
        top = row ? row.offsetTop : 0;
      }
      element.scrollTop = Math.max(0, top - (element.clientHeight || FALLBACK_VIEWPORT_PX) * 0.35);
      autoScrollTop.current = element.scrollTop;
      if (virtual) setViewport({ top: element.scrollTop, height: element.clientHeight });
    },
    [items, offsets, virtual],
  );
  const scrollToActive = useCallback(() => scrollToKey(activeKey), [scrollToKey, activeKey]);

  // A recap chip points at a segment: stop following the playhead and go there.
  useLayoutEffect(() => {
    if (highlightNonce === 0 || !highlightKey) return;
    setFollow(false);
    scrollToKey(highlightKey);
    // Each click (a new nonce) scrolls again, even to the same segment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightNonce]);

  useLayoutEffect(() => {
    if (follow) scrollToActive();
    // Follow the active row, not every re-measure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, follow]);

  // A filter change shows a different list: start following again.
  useEffect(() => setFollow(true), [rowProps.filter]);

  const stopFollowing = (): void => setFollow(false);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(event.key))
      stopFollowing();
  };

  const rendered = items.slice(first, last);

  return (
    <div className={styles.listWrap}>
      <div
        ref={scrollerRef}
        className={styles.list}
        data-testid="replay-transcript-scroller"
        onScroll={onScroll}
        onWheel={stopFollowing}
        onTouchMove={stopFollowing}
        onKeyDown={onKeyDown}
      >
        {empty}
        {items.length > 0 && (
          <ul className={styles.rows} data-virtual={virtual || undefined}>
            {virtual && first > 0 && <li aria-hidden="true" style={{ height: offsets[first] }} />}
            {rendered.map((item) =>
              item.kind === "part" ? (
                <li
                  key={item.key}
                  ref={measure(item.key)}
                  className={styles.partRow}
                  data-testid="replay-part-row"
                >
                  {item.label}
                </li>
              ) : item.kind === "header" ? (
                <li
                  key={item.key}
                  ref={measure(item.key)}
                  className={styles.turnHeader}
                  data-track={item.track}
                  data-speaker-color={
                    // An unknown voice gets no dot: slot 0 is Speaker 1's color.
                    item.voiceId !== null &&
                    rowProps.resolved.voicesByChannel[item.track].length > 1
                      ? item.speakerColorIndex % 6
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className={styles.turnButton}
                    aria-label={`${t("speakers.renameTitle")}: ${item.speakerLabel}`}
                    aria-haspopup="dialog"
                    aria-expanded={popover?.kind === "rename" && popover.triggerKey === item.key}
                    disabled={item.voiceId === null}
                    onClick={(event) => openRename(event, item)}
                  >
                    <span className={styles.turnDot} aria-hidden="true" />
                    <span className={styles.turnLabel}>{item.speakerLabel}</span>
                  </button>
                </li>
              ) : (
                <TranscriptRow
                  key={item.key}
                  rowRef={measure(item.key)}
                  segment={item.segment}
                  active={item.key === activeKey}
                  highlighted={item.key === highlightKey}
                  editing={editing === item.key}
                  reassignOpen={popover?.kind === "reassign" && popover.triggerKey === item.key}
                  onEdit={(on) => setEditing(on ? item.key : null)}
                  onReassign={(event) => openReassign(event, item.segment, item.key)}
                  {...rowProps}
                  onPlayFrom={(segment) => {
                    setFollow(true);
                    rowProps.onPlayFrom(segment);
                  }}
                />
              ),
            )}
            {virtual && last < items.length && (
              <li aria-hidden="true" style={{ height: offsets[items.length]! - offsets[last]! }} />
            )}
          </ul>
        )}
      </div>
      {!follow && playing && activeKey && (
        <button
          type="button"
          className={styles.jumpPill}
          onClick={() => {
            setFollow(true);
            scrollToActive();
          }}
        >
          <ArrowDown size={12} aria-hidden="true" />
          {t("replay.jumpToNow")}
        </button>
      )}
      {popover?.kind === "rename" && (
        <SpeakerPopover
          kind="rename"
          anchor={popover.anchor}
          voiceId={popover.voiceId}
          currentName={popover.currentName}
          resolved={rowProps.resolved}
          suggestions={rowProps.speakerSuggestions ?? []}
          onRename={rowProps.onRenameSpeaker}
          onMerge={rowProps.onMergeSpeaker}
          onClose={closePopover}
        />
      )}
      {popover?.kind === "reassign" && (
        <SpeakerPopover
          kind="reassign"
          anchor={popover.anchor}
          segmentKey={popover.segment.key}
          track={popover.segment.track}
          currentVoiceId={popover.segment.voiceId}
          resolved={rowProps.resolved}
          speakers={rowProps.speakers}
          hasUnattributed={hasUnattributedOn(
            rowProps.resolved,
            rowProps.segments,
            popover.segment.track,
          )}
          onReassign={rowProps.onReassignSpeaker}
          onClose={closePopover}
        />
      )}
    </div>
  );
}

/** True when a channel has an implicit default or unknown voice on the page. */
function hasUnattributedOn(
  resolved: ResolvedSessionSpeakers,
  segments: readonly ReplaySegment[],
  track: CallAudioTrack,
): boolean {
  const known = resolved.voicesByChannel[track];
  return segments.some(
    (segment) =>
      segment.track === track && (segment.voiceId === null || !known.includes(segment.voiceId)),
  );
}

function TranscriptRow({
  rowRef,
  segment,
  active,
  highlighted = false,
  editing,
  reassignOpen,
  onEdit,
  onReassign,
  positionMs,
  canPlay,
  review,
  onPlayFrom,
  onLoop,
  onToggleFlag,
  onSaveEdit,
}: Pick<
  TranscriptPanelProps,
  "positionMs" | "canPlay" | "review" | "onPlayFrom" | "onLoop" | "onToggleFlag" | "onSaveEdit"
> & {
  rowRef: (element: HTMLLIElement | null) => void;
  segment: ReplaySegment;
  active: boolean;
  highlighted?: boolean;
  editing: boolean;
  reassignOpen: boolean;
  onEdit: (on: boolean) => void;
  onReassign: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const t = useTranslations();
  const text = displayText(segment);
  const flaggedForReview = review && needsReview(segment);
  const time = formatClock(segment.startMs);
  const reasonId = useId();

  let body: ReactNode = text;
  if (active) {
    const parts = karaokeParts(segment, positionMs);
    body = parts.word ? (
      <>
        {parts.before}
        <mark className={styles.word}>{parts.word}</mark>
        {parts.after}
      </>
    ) : (
      parts.before
    );
  }

  const content = (
    <>
      <span className={styles.rowTime}>{time}</span>
      <span className={styles.rowText} data-review={flaggedForReview || undefined}>
        {body}
      </span>
    </>
  );

  return (
    <li
      ref={rowRef}
      className={styles.row}
      data-key={segment.key}
      data-track={segment.track}
      data-speaker-overridden={segment.isSpeakerOverridden || undefined}
      data-active={active || undefined}
      data-highlighted={highlighted || undefined}
      aria-current={active ? "true" : undefined}
    >
      <div className={styles.rowLine}>
        {canPlay ? (
          <button type="button" className={styles.rowMain} onClick={() => onPlayFrom(segment)}>
            {content}
          </button>
        ) : (
          <div className={styles.rowMain}>{content}</div>
        )}
        {flaggedForReview && (
          // In-DOM tooltip, never a `title` (ADR-0073): why Review flags it.
          <span
            className={styles.rowAlert}
            role="img"
            tabIndex={0}
            aria-label={t("replay.mayBeWrong")}
            aria-describedby={reasonId}
            data-reason={reasonOf(segment)}
          >
            <CircleAlert size={12} aria-hidden="true" />
            <span id={reasonId} className={styles.tooltip} role="tooltip">
              {t(REASON_KEYS[reasonOf(segment)])}
            </span>
          </span>
        )}
      </div>
      {segment.editedText !== undefined && !editing && (
        <span className={styles.editedBadge} tabIndex={0}>
          {t("replay.edited")}
          <span className={styles.tooltip} role="tooltip">
            {t("replay.originalText", { text: segment.text })}
          </span>
        </span>
      )}
      {editing ? (
        <InlineEditor
          segment={segment}
          onCancel={() => onEdit(false)}
          onSave={(value) => {
            onEdit(false);
            onSaveEdit(segment, value);
          }}
        />
      ) : (
        // Always in the DOM; CSS reveals them on hover or keyboard focus.
        <div className={styles.rowActions}>
          <button
            type="button"
            className={styles.rowAction}
            aria-haspopup="dialog"
            aria-expanded={reassignOpen}
            onClick={onReassign}
          >
            <Users size={11} aria-hidden="true" />
            {t("speakers.reassignAction")}
          </button>
          {canPlay && (
            <button type="button" className={styles.rowAction} onClick={() => onLoop(segment)}>
              <Repeat size={11} aria-hidden="true" />
              {t("replay.playThis")}
            </button>
          )}
          <button
            type="button"
            className={styles.rowAction}
            aria-pressed={segment.flagged}
            onClick={() => onToggleFlag(segment)}
          >
            <Flag size={11} aria-hidden="true" />
            {segment.flagged ? t("replay.unmarkWrong") : t("replay.markWrong")}
          </button>
          <button type="button" className={styles.rowAction} onClick={() => onEdit(true)}>
            <Pencil size={11} aria-hidden="true" />
            {t("replay.editText")}
          </button>
        </div>
      )}
    </li>
  );
}

const REASON_KEYS = {
  "low-confidence": "replay.suspectLowConfidence",
  garbled: "replay.suspectGarbled",
  echo: "replay.suspectEcho",
  person: "replay.suspectMarked",
} as const satisfies Record<SuspectReason | "person", string>;

/** The engine's reason first; a line only the person flagged says so. */
function reasonOf(segment: ReplaySegment): SuspectReason | "person" {
  return segment.suspectReason ?? "person";
}

function InlineEditor({
  segment,
  onSave,
  onCancel,
}: {
  segment: ReplaySegment;
  onSave: (value: string | null) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [value, setValue] = useState(displayText(segment));

  const save = (): void => {
    const trimmed = value.trim();
    // Saving the original (or nothing) is the same as having no edit.
    onSave(trimmed === "" || trimmed === segment.text ? null : trimmed);
  };

  return (
    <div className={styles.editor}>
      <textarea
        className={styles.editorInput}
        aria-label={t("replay.editLabel")}
        value={value}
        autoFocus
        rows={2}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") onCancel();
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            save();
          }
        }}
      />
      <div className={styles.editorActions}>
        {segment.editedText !== undefined && (
          <button type="button" className={styles.rowAction} onClick={() => onSave(null)}>
            {t("replay.restoreOriginal")}
          </button>
        )}
        <span className={styles.spacer} />
        <button type="button" className={styles.rowAction} onClick={onCancel}>
          {t("replay.cancel")}
        </button>
        <button type="button" className={styles.rowActionPrimary} onClick={save}>
          {t("replay.save")}
        </button>
      </div>
    </div>
  );
}

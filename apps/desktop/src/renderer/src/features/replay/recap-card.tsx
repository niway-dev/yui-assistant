import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import { Check, ChevronDown } from "lucide-react";
import {
  evidenceSegmentKey,
  isUnstructuredRecapBody,
  onsetOfKey,
  type CallRecapEngine,
  type CallRecapFile,
  type CallRecapState,
  type RecapBody,
  type RecapChecklistStatus,
  type RecapOwner,
} from "@shared/types";
import { FreeSessionsRefusal } from "@renderer/features/free-sessions/free-sessions-refusal";
import { handleFreeSessionsRefusal } from "@renderer/features/free-sessions/gate-store";
import { Button } from "@renderer/ui/button";
import { useReplayPage } from "./replay-page-context";
import { formatClock } from "./replay-transcript";
import styles from "./recap.module.css";
import { useCallRecap } from "./use-call-recap";

const TIER_KEYS: Record<string, MessageKey> = {
  LOCAL: "recap.engineLocal",
  CLOUD: "recap.engineCloud",
  BYOK: "recap.engineByok",
};

const CHECKLIST_KEYS: Record<RecapChecklistStatus, MessageKey> = {
  done: "recap.statusDone",
  open: "recap.statusOpen",
  skipped: "recap.statusSkipped",
};

function useEngineLabel(): (engine: CallRecapEngine) => string {
  const t = useTranslations();
  return (engine) => {
    const tierKey = TIER_KEYS[engine.tier];
    return t("recap.engineLabel", {
      tier: tierKey ? t(tierKey) : engine.tier,
      model: engine.modelId,
    });
  };
}

/**
 * The call's recap (ADR-0082), first on the call page: a summary, then
 * Decisions, Open items, Action items, Questions asked to Yui and Checklist,
 * each point with evidence chips that move the replay to the segment and
 * point at it in the transcript. The header names the version, the engine
 * and the date, picks another version (in-DOM, ADR-0073) and regenerates.
 */
export function RecapCard({ sessionId, startedAt }: { sessionId: string; startedAt: number }) {
  const t = useTranslations();
  const locale = useLocale();
  const { view, error, refusal, version, selectVersion, regenerate } = useCallRecap(sessionId);
  const engineLabel = useEngineLabel();

  useEffect(() => {
    if (refusal) handleFreeSessionsRefusal(refusal);
  }, [refusal]);

  const state: CallRecapState | undefined = view?.state;
  const recap = view?.recap ?? null;
  const generating = state?.status === "generating";
  const versions = view?.versions ?? [];

  const title = t("recap.title");
  let meta: string | null = null;
  if (recap) {
    meta = t("recap.header", {
      version: recap.version,
      count: Math.max(versions.length, recap.version),
      engine: engineLabel(recap.engine),
      date: new Date(recap.createdAt).toLocaleDateString(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    });
  }

  let body: ReactNode;
  if (!view) {
    body = (
      <p className={styles.hint}>
        {error ? t("recap.loadFailed", { message: error }) : t("recap.loading")}
      </p>
    );
  } else if (recap) {
    body = (
      <>
        {generating && <p className={styles.hint}>{t("recap.generatingNew")}</p>}
        {state?.status === "failed" && <StateNote state={state} />}
        <RecapBodyView recap={recap} startedAt={startedAt} />
      </>
    );
  } else {
    body = <StateNote state={view.state} />;
  }

  const showRetry =
    !generating &&
    !recap &&
    (state?.status === "failed" || (state?.status === "pending" && state.lastError !== undefined));
  const showGenerate = !generating && !recap && state?.status === "not-started";

  return (
    <section
      className={styles.card}
      aria-label={title}
      data-tone={state?.status === "failed" ? "warning" : undefined}
      data-testid="recap-card"
    >
      <div className={styles.head}>
        <h4 className={styles.title}>{title}</h4>
        {meta && <span className={styles.meta}>{meta}</span>}
        <span className={styles.spacer} />
        {versions.length > 1 && recap && (
          <VersionPicker
            versions={versions}
            current={recap.version}
            following={version === null}
            onPick={(picked) => selectVersion(picked === versions.at(-1) ? null : picked)}
          />
        )}
        {showRetry && (
          <Button type="button" variant="secondary" onClick={() => void regenerate()}>
            {t("recap.retry")}
          </Button>
        )}
        {showGenerate && (
          <Button type="button" variant="secondary" onClick={() => void regenerate()}>
            {t("recap.generate")}
          </Button>
        )}
        {(recap || generating) && (
          <Button
            type="button"
            variant="secondary"
            disabled={generating}
            onClick={() => void regenerate()}
          >
            {generating ? t("recap.generating") : t("recap.regenerate")}
          </Button>
        )}
      </div>
      {error && view && (
        <p className={styles.error} role="alert">
          {t("recap.loadFailed", { message: error })}
        </p>
      )}
      {refusal && (
        <div className={styles.freeSessionsRefusal} data-testid="recap-free-sessions-refusal">
          <FreeSessionsRefusal code={refusal} />
        </div>
      )}
      {body}
    </section>
  );
}

function StateNote({ state }: { state: CallRecapState }) {
  const t = useTranslations();
  switch (state.status) {
    case "generating":
      return (
        <p className={styles.hint} role="status">
          {t("recap.generatingBody")}
        </p>
      );
    case "pending":
      return (
        <>
          <p className={styles.stateTitle}>{t("recap.pending")}</p>
          {state.lastError ? (
            <p className={styles.error}>{t("recap.lastError", { message: state.lastError })}</p>
          ) : (
            <p className={styles.hint}>{t("recap.pendingBody")}</p>
          )}
        </>
      );
    case "failed":
      return (
        <>
          <p className={styles.stateTitle}>{t("recap.failedTitle")}</p>
          {state.lastError && (
            <p className={styles.error}>{t("recap.lastError", { message: state.lastError })}</p>
          )}
        </>
      );
    case "refused":
      return (
        <>
          <p className={styles.stateTitle}>{t("recap.refused")}</p>
          <p className={styles.hint}>{t("recap.refusedBody")}</p>
        </>
      );
    case "not-started":
    case "complete":
      return <p className={styles.hint}>{t("recap.notStarted")}</p>;
  }
}

function RecapBodyView({ recap, startedAt }: { recap: CallRecapFile; startedAt: number }) {
  const t = useTranslations();
  if (isUnstructuredRecapBody(recap.body)) {
    return (
      <>
        <p className={styles.hint}>{t("recap.unstructuredNote")}</p>
        <p className={styles.unstructured}>{recap.body.unstructured}</p>
      </>
    );
  }
  const body: RecapBody = recap.body;
  const evidence = (ids: readonly number[] | undefined) => (
    <EvidenceChips recap={recap} ids={ids ?? []} startedAt={startedAt} />
  );
  const empty =
    body.summary.length === 0 &&
    body.decisions.length === 0 &&
    body.open_items.length === 0 &&
    body.action_items.length === 0 &&
    body.questions_asked_to_yui.length === 0 &&
    body.checklist.length === 0;
  if (empty) return <p className={styles.hint}>{t("recap.nothingToReport")}</p>;

  return (
    <div className={styles.body}>
      {body.summary && <p className={styles.summary}>{body.summary}</p>}

      {body.decisions.length > 0 && (
        <RecapSection title={t("recap.decisions")}>
          {body.decisions.map((point, index) => (
            <li key={index} className={styles.point}>
              <span className={styles.pointText}>{point.text}</span>
              {evidence(point.evidence)}
            </li>
          ))}
        </RecapSection>
      )}

      {body.open_items.length > 0 && (
        <RecapSection title={t("recap.openItems")}>
          {body.open_items.map((point, index) => (
            <li key={index} className={styles.point}>
              {(point.owner || point.ownerLabel) && (
                <OwnerChip owner={point.owner} label={point.ownerLabel} />
              )}
              <span className={styles.pointText}>{point.text}</span>
              {evidence(point.evidence)}
            </li>
          ))}
        </RecapSection>
      )}

      {body.action_items.length > 0 && (
        <RecapSection title={t("recap.actionItems")}>
          {body.action_items.map((point, index) => (
            <li key={index} className={styles.point}>
              {(point.owner || point.ownerLabel) && (
                <OwnerChip owner={point.owner} label={point.ownerLabel} />
              )}
              <span className={styles.pointText}>{point.text}</span>
              {point.due && (
                <span className={styles.pill}>{t("recap.due", { due: point.due })}</span>
              )}
              {evidence(point.evidence)}
            </li>
          ))}
        </RecapSection>
      )}

      {body.questions_asked_to_yui.length > 0 && (
        <RecapSection title={t("recap.questions")}>
          {body.questions_asked_to_yui.map((point, index) => {
            const markerKey = recap.markerKeys[point.marker_id - 1];
            const onset = markerKey ? onsetOfKey(markerKey) : null;
            return (
              <li key={index} className={styles.point}>
                <span className={styles.pill} data-tone={point.answered ? "success" : "warning"}>
                  {point.answered ? t("recap.answered") : t("recap.unanswered")}
                </span>
                <span className={styles.pointText}>{point.question}</span>
                {onset !== null && (
                  <span className={styles.chips}>
                    <SeekChip at={onset} startedAt={startedAt} segmentKey={null} />
                  </span>
                )}
              </li>
            );
          })}
        </RecapSection>
      )}

      {body.checklist.length > 0 && (
        <RecapSection title={t("recap.checklist")}>
          {body.checklist.map((point, index) => (
            <li key={index} className={styles.point}>
              <span className={styles.pill} data-status={point.status}>
                {point.status === "done" && <Check size={11} aria-hidden="true" />}
                {t(CHECKLIST_KEYS[point.status])}
              </span>
              <span className={styles.pointText}>{point.item}</span>
              {evidence(point.evidence)}
            </li>
          ))}
        </RecapSection>
      )}
    </div>
  );
}

function RecapSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.section}>
      <h5 className={styles.sectionTitle}>{title}</h5>
      <ul className={styles.points}>{children}</ul>
    </div>
  );
}

function OwnerChip({ owner, label }: { owner?: RecapOwner; label?: string }) {
  const t = useTranslations();
  const fallback = owner === "me" ? t("recap.ownerMe") : t("recap.ownerThem");
  return (
    <span className={styles.owner} data-owner={owner}>
      {label ?? fallback}
    </span>
  );
}

/** One chip per id that resolves to a segment; an id that does not shows nothing (spec "Evidence"). */
function EvidenceChips({
  recap,
  ids,
  startedAt,
}: {
  recap: CallRecapFile;
  ids: readonly number[];
  startedAt: number;
}) {
  const chips = ids
    .map((id) => evidenceSegmentKey(recap, id))
    .filter((key): key is string => key !== null)
    .map((key) => ({ key, onset: onsetOfKey(key) }))
    .filter((chip): chip is { key: string; onset: number } => chip.onset !== null);
  if (chips.length === 0) return null;
  return (
    <span className={styles.chips}>
      {chips.map((chip) => (
        <SeekChip key={chip.key} at={chip.onset} startedAt={startedAt} segmentKey={chip.key} />
      ))}
    </span>
  );
}

/**
 * Seeks to the instant `at` (epoch ms, the segment key's onset). On the replay
 * page the instant goes through the page's own timeline, so a chip into a
 * later part of a resumed call (ADR-0083) lands in that part and reads
 * "Part 2 · 03:12"; on its own it falls back to `at − startedAt`.
 */
function SeekChip({
  at,
  startedAt,
  segmentKey,
}: {
  at: number;
  startedAt: number;
  segmentKey: string | null;
}) {
  const t = useTranslations();
  const page = useReplayPage();
  const positionMs = Math.max(0, page ? page.positionOf(at) : at - startedAt);
  const time = page ? page.formatPosition(positionMs) : formatClock(positionMs);
  return (
    <button
      type="button"
      className={styles.chip}
      aria-label={t("recap.evidence", { time })}
      data-active={(segmentKey !== null && page?.highlightedKey === segmentKey) || undefined}
      onClick={() => {
        if (!page) return;
        if (page.hasAudio) page.seek(positionMs);
        if (segmentKey) page.highlightSegment(segmentKey);
      }}
    >
      {time}
    </button>
  );
}

/** "v2 ▾": an in-DOM list of versions (no native `<select>`, ADR-0073). */
function VersionPicker({
  versions,
  current,
  following,
  onPick,
}: {
  versions: readonly number[];
  current: number;
  following: boolean;
  onPick: (version: number) => void;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const latest = versions.at(-1);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.pickerRoot} ref={rootRef}>
      <button
        type="button"
        className={styles.pickerButton}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("recap.versionPicker")}
        data-following={following || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        v{current}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <ul className={styles.pickerList} role="listbox" aria-label={t("recap.versionPicker")}>
          {[...versions].reverse().map((option) => (
            <li
              key={option}
              role="option"
              aria-selected={option === current}
              tabIndex={0}
              className={styles.pickerOption}
              onClick={() => {
                setOpen(false);
                onPick(option);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setOpen(false);
                  onPick(option);
                }
              }}
            >
              {option === latest
                ? t("recap.versionLatest", { version: option })
                : t("recap.versionOption", { version: option })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

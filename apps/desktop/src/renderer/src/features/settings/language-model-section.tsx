import { useEffect, useRef } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { isRunnable, type LlmModelState } from "@shared/types";
import { localModelOf, withLocalModel } from "@renderer/app/answers-edit";
import { useSettings } from "@renderer/app/settings-store";
import { LlmDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { MemoryFitNote } from "@renderer/features/models/memory-fit-note";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { useSession } from "@renderer/features/session/session-context";
import { formatMemory, formatModelSize } from "./model-size";
import styles from "./language-model-section.module.css";

/**
 * The language-model control (`task-5-brief.md`),
 * `model-section.tsx`'s counterpart for `local-llama` reasoning, drawn in the
 * Settings v2 shape: one card whose header names this Mac's memory, a
 * disabled-during-a-session `radiogroup` of catalog rows (name, the memory
 * suggestion as a pill, one mono line of size, tier and languages, and the
 * state on the right), then the footnote. Size and scope are catalog facts,
 * on-disk is a filesystem fact.
 *
 * It does not share `model-section.tsx`'s row component, because the two
 * catalogs have a genuinely different readiness axis. `WHISPER_CATALOG` is
 * always fully verified — "on disk or not" is the only question a Whisper
 * row ever asks. `LLM_CATALOG` also includes unverified entries: those rows
 * have no measured size and are drawn inert on purpose. Forcing one
 * shared row component to also carry that branch would be exactly the
 * "wrapper that fits both by accident" the plan's own self-review warns
 * against — see this file's `LanguageModelRow` instead.
 *
 * Download/Cancel/Retry (roadmap §1) are the same `LlmDownloadPanel`/
 * `useLlmDownloads` Home's Answers row uses — one shared hook and one
 * shared presentational piece instead of two near-identical copies, since
 * both surfaces drive the exact same `window.api.llmModels` calls. Unlike
 * `model-section.tsx`'s row (`Delete` included), there is still no delete
 * here: no product rule has asked for one yet.
 *
 * Selection here writes `AppSettings.answers` on the LOCAL tier with that
 * model: the one `reasoning-provider.ts`'s `computeLocalReasoningAvailable`
 * judges (see that function's own doc comment). The selected row says "In
 * use" once it can run; the radio alone marks a selection that cannot run
 * yet. Selecting an unverified entry is not offered: unlike a Whisper row
 * (always verified, so "not on disk yet" is the only ordinary state), an
 * unverified LLM entry cannot run at all, so there is nothing a selection
 * of it could honestly mean yet — the whole row, radio included, is disabled.
 *
 * The rule that outlives this task: never a claim that one model is
 * better or faster. The one suggestion allowed is a memory fact (ADR-0060):
 * the entry suggested for this Mac's memory, through `MemoryFitNote`, and
 * entries made for more memory than the Mac has. Language coverage is descriptive catalog
 * metadata (`entry.languages`), stated as what the model card says, never
 * as a tested claim. `data-testid="language-model-section"` wraps the whole
 * card, so this rule's own guard test covers the header and the footnote too.
 */
export function LanguageModelSection({ focus = false }: { focus?: boolean }) {
  const t = useTranslations();
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) rootRef.current?.scrollIntoView({ block: "center" });
  }, [focus]);
  const { currentSession } = useSession();
  const { settings, setAnswers } = useSettings();
  const selectedModelId = localModelOf(settings.answers);
  const { models, pendingIds, errors, download, cancel } = useLlmDownloads();
  const blockedBySession = currentSession !== null;
  // Every state carries the same machine memory; the header states it once.
  const machineMemoryBytes = models[0]?.machineMemoryBytes;

  const select = (modelId: string): void => {
    void setAnswers(withLocalModel(settings.answers, modelId));
  };

  return (
    <div data-testid="language-model-section" ref={rootRef}>
      <div className={styles.card}>
        <div className={styles.header}>
          {machineMemoryBytes === undefined
            ? t("languageModel.title")
            : t("languageModel.header", { memory: formatMemory(machineMemoryBytes) })}
        </div>
        {/* Honest about the cost of answering on this Mac (ADR-0068): it is the
            only engine while cloud answers are "Coming soon". */}
        <p className={styles.slowNote} data-testid="local-slow-note">
          {t("languageModel.slowNote")}
        </p>
        {blockedBySession && (
          <p className={styles.warning} role="alert">
            {t("languageModel.blockedBySession")}
          </p>
        )}
        <div role="radiogroup" aria-label={t("languageModel.title")}>
          {models.map((model) => (
            <LanguageModelRow
              key={model.entry.id}
              model={model}
              selected={selectedModelId === model.entry.id}
              disabled={blockedBySession}
              onSelect={() => select(model.entry.id)}
              downloadPending={pendingIds.has(model.entry.id)}
              downloadError={errors[model.entry.id] ?? null}
              onDownload={() => download(model.entry.id)}
              onCancelDownload={() => cancel(model.entry.id)}
            />
          ))}
        </div>
        <p className={styles.footnote}>{t("languageModel.hint")}</p>
        {/* The Llama 3.1 Community License asks for this wording wherever the model is offered. */}
        {models.some((model) => model.entry.license.startsWith("Llama")) && (
          <p className={styles.footnote} data-testid="built-with-llama">
            {t("languageModel.builtWithLlama")}
          </p>
        )}
      </div>
    </div>
  );
}

interface LanguageModelRowProps {
  model: LlmModelState;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  /** Roadmap §1 — the same download surface Home's Answers row uses, via `LlmDownloadPanel`. */
  downloadPending: boolean;
  downloadError: string | null;
  onDownload: () => void;
  onCancelDownload: () => void;
}

const TIER_LABEL_KEYS = {
  low: "languageModel.tierLow",
  medium: "languageModel.tierMedium",
  high: "languageModel.tierHigh",
} as const;

function LanguageModelRow({
  model,
  selected,
  disabled,
  onSelect,
  downloadPending,
  downloadError,
  onDownload,
  onCancelDownload,
}: LanguageModelRowProps) {
  const t = useTranslations();
  const { entry, onDisk, ready } = model;
  // An unverified entry cannot run at all — the whole row stays inert
  // regardless of session state, not only while one is running.
  const rowDisabled = disabled || !isRunnable(entry);
  /** What is true of this entry right now: running answers, on disk, or still to fetch. */
  const state: "in-use" | "installed" | "missing" =
    selected && ready ? "in-use" : onDisk ? "installed" : "missing";
  const stateLabel = {
    "in-use": t("languageModel.inUse"),
    installed: t("languageModel.onDisk"),
    missing: t("languageModel.notDownloaded"),
  }[state];

  return (
    <div className={styles.row} data-testid={`language-model-row-${entry.id}`}>
      <input
        type="radio"
        name="local-reasoning-model"
        className={styles.radio}
        checked={selected}
        disabled={rowDisabled}
        onChange={onSelect}
        aria-label={t("languageModel.select", { model: entry.id })}
      />
      <div className={styles.content}>
        <div className={styles.nameLine}>
          <span className={styles.name}>{entry.id}</span>
          <MemoryFitNote
            model={model}
            className={styles.meta}
            suggestedClassName={styles.suggested}
          />
        </div>
        <div className={styles.facts}>
          {isRunnable(entry) && <span className={styles.mono}>{formatModelSize(entry.bytes)}</span>}
          {entry.tier && <span>{t(TIER_LABEL_KEYS[entry.tier])}</span>}
          <span>
            {entry.languages.includes("*")
              ? t("languageModel.multilingual")
              : t("languageModel.languages", { languages: entry.languages.join(", ") })}
          </span>
        </div>
        {!isRunnable(entry) && <p className={styles.unverified}>{t("languageModel.unverified")}</p>}
        {/* Roadmap §1: nothing to show for an unverified entry (nothing to
            check a transfer against) or one already on disk with the
            engine present — `LlmDownloadPanel` itself decides, so this
            renders unconditionally rather than duplicating that logic
            here. `showSize={false}`: the facts line above already states it. */}
        <LlmDownloadPanel
          model={model}
          pending={downloadPending}
          error={downloadError}
          onDownload={onDownload}
          onCancel={onCancelDownload}
          showSize={false}
        />
      </div>
      {isRunnable(entry) && (
        <span className={styles.status} data-state={state}>
          {stateLabel}
        </span>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { type MessageKey, useLocale, useTranslations } from "@invisible-assistant/i18n";
import { Monitor, Play, ShieldCheck, ShieldOff } from "lucide-react";
import {
  DEFAULT_LLM_MODEL_ID,
  isImplementedTranscriptionMode,
  isRunnable,
  llmCatalogEntry,
  TRANSCRIPTION_LANGUAGE,
  type AudioMode,
  type CaptureDisplayOption,
  type ModelTier,
  type ReasoningMode,
  parseTranscriptionValue,
  QUICK_CALL_NAME,
  QUICK_CALL_SLUG,
  transcriptionOptionFor,
  transcriptionOptionsByAvailability,
  type TranscriptionMode,
} from "@shared/types";
import { describeCoverage, type CoverageKeys } from "@renderer/features/settings/language-coverage";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { LlmDownloadPanel, ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { usePermissionStatuses } from "@renderer/features/onboarding/use-permission-statuses";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./home.module.css";
import { lastUsedByProfile, orderByRecent } from "./profile-order";
import { ProfilePicker, QUICK_SELECTION } from "./profile-picker";
import { formatSessionDate, sessionMinutes } from "./session-meta";
import { useSessionDraft } from "./use-session-draft";

/** Home's wording for the phrase `describeCoverage` builds. */
const HOME_COVERAGE_KEYS: CoverageKeys = {
  all: "home.transcriptAllLanguages",
  list: "home.transcriptLanguages",
  count: "home.transcriptLanguageCount",
};

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Why a disabled option is disabled, folded into the button's accessible name and its tooltip — the segment itself stays the width of its label. */
  note?: string;
}

/**
 * A small, fixed set of mutually exclusive choices, rendered as buttons
 * rather than a `<select>` so a not-yet-built option stays visible instead
 * of hiding inside a closed dropdown (product rule: "draw every control the
 * design calls for, including the ones not built yet").
 */
function Segmented<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
}: {
  ariaLabel: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.segmented} role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={styles.segmentedButton}
          aria-pressed={option.value === value}
          aria-label={option.note ? `${option.label} — ${option.note}` : undefined}
          title={option.note}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Card A's row grammar, identical on all four rows — a fixed label, a
 * fixed-width control, and a note that takes the rest. The consistency is
 * the whole reason the screen is short: one row per decision, no stacked
 * cards, nothing to scroll past to reach Start.
 */
function SettingRow({
  label,
  control,
  note,
}: {
  label: string;
  control: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.label}>{label}</div>
      <div className={styles.control}>{control}</div>
      {/* A `<div>`, not a `<p>`: the Answers row's note can hold the local-model
          download panel (`llm-download-panel.tsx`), whose own root is a block
          element — invalid nested inside a `<p>`. */}
      <div className={styles.note}>{note}</div>
    </div>
  );
}

/** Card B's rows: the label (and any consequence under it) on the left, the control on the right. */
function CaptureRow({
  label,
  hint,
  control,
}: {
  label: string;
  hint?: ReactNode;
  control: ReactNode;
}) {
  return (
    <div className={styles.captureRow}>
      <div className={styles.captureLabel}>
        <div className={styles.label}>{label}</div>
        {hint && <p className={styles.hint}>{hint}</p>}
      </div>
      <div className={styles.captureControl}>{control}</div>
    </div>
  );
}

/** `""` stands for "no display resolved yet" — a native `<select>`'s value is always a string. */
const NO_DISPLAY_VALUE = "";

/**
 * Where *answers* run — the real `reasoningMode` axis (D14), not a separate
 * preference. Transcription has no cloud option at all (ADR-0025: one local
 * engine, nothing else to choose), so this row used to be drawn as a "Runs
 * on" toggle with Cloud permanently disabled — a control for a decision the
 * app was not actually making. "This Mac" now means `local-llama` and
 * "Cloud, your keys" means `gemini`, the same values the Answers select
 * already switches between; this row only decides *which side* of that
 * select is offered.
 */
const ANSWERS_RUN_ON_HINT_KEY: Record<ReasoningMode, MessageKey> = {
  "local-llama": "home.thisMacHint",
  gemini: "home.cloudHint",
  openai: "home.cloudHint",
  anthropic: "home.cloudHint",
};

/** How many finished sessions the side column offers by name; the rest are behind "All". */
const RESUMABLE_COUNT = 2;

interface ProfileSummary {
  notes: number;
  items: number;
}

export interface HomePageProps {
  /** "Change defaults" and "Add a key" — the links on this screen that edit stored values, and they navigate away to do it. `section` names the Settings row to land on. */
  onOpenSettings: (section?: "geminiKey" | "openaiKey" | "anthropicKey") => void;
  /** "All", and each resumable card: History, with that session already open when one is named. */
  onOpenHistory: (sessionId?: string) => void;
  /** "New profile" and "Create your first profile": the Profiles page, with its create form already open when `create` is set. */
  onOpenProfiles: (options?: { create?: boolean }) => void;
  /** "Fix in setup", beside a Start that is not ready: the setup wizard, opened as a replay (Settings' "Run setup again"). */
  onOpenSetup: () => void;
}

/**
 * Engine names, by mode — the *detail*, not the label.
 *
 * The option used to read "Parakeet parakeet-tdt-0.6b-v3", which says the
 * vendor twice and the checkpoint once, and tells a person nothing they
 * wanted. What they are choosing is "the local model"; which local model is a
 * detail, so the label says the former and the note carries the latter.
 */

const TRANSCRIPTION_ENGINE_KEYS = {
  "local-parakeet": "home.transcriptionParakeet",
  "gemini-live": "home.transcriptGeminiLive",
} as const satisfies Record<TranscriptionMode, MessageKey>;

const GEMINI_ANSWER_VALUE = "gemini" satisfies ReasoningMode;
const OPENAI_ANSWER_VALUE = "openai" satisfies ReasoningMode;
const ANTHROPIC_ANSWER_VALUE = "anthropic" satisfies ReasoningMode;

type CloudReasoningMode = Exclude<ReasoningMode, "local-llama">;

/** Which cloud provider a draft names, if any: the "Cloud" side of "Answers run on" covers all three (ADR-0030, ADR-0031). */
function cloudModeOf(mode: ReasoningMode): CloudReasoningMode | null {
  return mode === "local-llama" ? null : mode;
}
const LOCAL_ANSWER_PREFIX = "local:";

function localAnswerValue(modelId: string): string {
  return `${LOCAL_ANSWER_PREFIX}${modelId}`;
}

const ANSWER_TIER_KEYS = {
  low: "home.answerTierLow",
  medium: "home.answerTierMedium",
  high: "home.answerTierHigh",
} as const satisfies Record<ModelTier, MessageKey>;

/**
 * Home — "Start a session". One job: start a session with the right
 * settings. Everything on it is either a per-session override, seeded from
 * Settings and never written back (`useSessionDraft`), or a way back into a
 * previous session.
 *
 * Start lives in the header, not at the bottom of a scroll: a person who
 * opens this window already intends to start, and making them scroll past
 * configuration to reach the button inverts the priority. The body is what
 * scrolls, and only on a window smaller than the design's minimum.
 *
 * Every row the design calls for is drawn, including the one this build
 * genuinely cannot run at all (Gemini Live streaming transcription) — shown
 * disabled with `home.notBuilt` rather than hidden, so the product's whole
 * shape stays visible. "Answers run on" is not that kind of row: it is the
 * real `reasoningMode` axis (D14), so both sides are selectable — This Mac
 * and Cloud, your keys — and the Answers select below swaps between the
 * local catalog and Gemini with it, never mixing the two. The local answer
 * model is different again in kind from either: it is built, so each
 * verified local model is listed by name and tier, disabled only while
 * `llmModels.list()` reports it is not ready to run. The choice belongs to
 * this session; Settings keeps the default.
 */
export function HomePage({
  onOpenSettings,
  onOpenHistory,
  onOpenProfiles,
  onOpenSetup,
}: HomePageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const {
    profiles,
    loading: profilesLoading,
    createProfile,
    refresh: refreshProfiles,
  } = useProfiles();
  const { sessions } = useSessionHistory();
  const { start, error } = useSession();
  const { captureVisible } = useCaptureVisibility();
  const [refusal, setRefusal] = useState<string | null>(null);
  const draft = useSessionDraft();

  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [starting, setStarting] = useState(false);
  // The quick call is a choice beside the profiles, not a profile: with none
  // to pick it is the only choice, so it is selected without being clicked.
  const [quickPicked, setQuickPicked] = useState(false);
  // The setup wizard's destination (`setup-handoff.ts`): the profile it just
  // created, which this page's list loaded too early to contain, or the
  // quick call. Applied once, then cleared.
  const setupHandoff = useSetupHandoff((state) => state.pending);
  const clearSetupHandoff = useSetupHandoff((state) => state.clear);
  const { setProfileSlug } = draft;
  useEffect(() => {
    if (setupHandoff === null) return;
    if (setupHandoff.kind === "profile") {
      setQuickPicked(false);
      setProfileSlug(setupHandoff.slug);
      void refreshProfiles();
    } else {
      setQuickPicked(true);
    }
    clearSetupHandoff();
  }, [setupHandoff, setProfileSlug, refreshProfiles, clearSetupHandoff]);
  // Which local models can actually run right now, plus the in-app download
  // affordance for the ones that can't yet (roadmap §1) — the same hook
  // Settings' language-model section uses, so the two surfaces never
  // disagree about a download's live progress or a model's on-disk state.
  const {
    models: localModels,
    pendingIds: downloadPendingIds,
    errors: downloadErrors,
    download: downloadLocalModel,
    cancel: cancelLocalModelDownload,
  } = useLlmDownloads();
  // Whether a Gemini key is stored — `null` until the read resolves, so the
  // "add a key" note never flashes for a person who has one. Re-read on
  // every mount: coming back from Settings after pasting one shows it.
  const [geminiHasKey, setGeminiHasKey] = useState<boolean | null>(null);
  const [openaiHasKey, setOpenaiHasKey] = useState<boolean | null>(null);
  const [anthropicHasKey, setAnthropicHasKey] = useState<boolean | null>(null);
  const {
    installed: engineInstalled,
    modelFor: transcriptionModelFor,
    pending: transcriptionDownloadPending,
    error: transcriptionDownloadError,
    download: downloadTranscriptionModel,
    cancel: cancelTranscriptionModelDownload,
  } = useTranscriptionEngines();

  useEffect(() => {
    void window.api.credentials.geminiHasKey().then(setGeminiHasKey);
    void window.api.credentials.openaiHasKey().then(setOpenaiHasKey);
    void window.api.credentials.anthropicHasKey().then(setAnthropicHasKey);
  }, []);

  const selectedTranscription = transcriptionOptionFor(draft.settings.transcriptionMode, undefined);
  // The selected engine's checkpoint, when it still has to be downloaded —
  // the panel below the choice, like the Answers row's.
  const missingTranscriptionModel =
    selectedTranscription && engineInstalled(selectedTranscription.mode) === false
      ? transcriptionModelFor(selectedTranscription.mode)
      : null;

  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!draft.profileSlug) {
      setSummary(null);
      return;
    }
    void window.api.profiles.get(draft.profileSlug).then((snapshot) => {
      if (cancelled || !snapshot) return;
      const items = snapshot.checklist.text
        .split("\n")
        .filter((line) => line.trim().length > 0).length;
      setSummary({ notes: snapshot.notes.length, items });
    });
    return () => {
      cancelled = true;
    };
  }, [draft.profileSlug]);

  const noProfiles = !profilesLoading && profiles.length === 0;
  const isQuick = quickPicked || noProfiles;
  const selection = isQuick ? QUICK_SELECTION : draft.profileSlug;
  const orderedProfiles = useMemo(
    () => orderByRecent(profiles, lastUsedByProfile(sessions)),
    [profiles, sessions],
  );
  const lastUsedText = useMemo(() => {
    const text = new Map<string, string>();
    for (const [slug, at] of lastUsedByProfile(sessions)) {
      text.set(slug, t("home.lastUsed", { date: formatSessionDate(locale, at) }));
    }
    return text;
  }, [sessions, locale, t]);

  const primaryDisplay = displays.find((display) => display.isPrimary) ?? displays[0];
  const effectiveDisplayId =
    draft.settings.captureDisplayId ?? primaryDisplay?.id ?? NO_DISPLAY_VALUE;
  const effectiveDisplay = displays.find((display) => display.id === effectiveDisplayId);

  // Only sessions that ended can be picked up; an open one is the session
  // running right now, and the widget owns that.
  const resumable = sessions
    .filter((session) => session.endedAt !== null)
    .slice(0, RESUMABLE_COUNT);

  const profileName = (slug: string): string =>
    slug === QUICK_CALL_SLUG
      ? t("home.quickCall")
      : (profiles.find((profile) => profile.slug === slug)?.name ?? slug);

  // P2-b (review): a profile's own `model:` override (D12) beats the
  // session's Home choice — ADR-0015 "Model precedence". Surfaced here only
  // when it genuinely names a local catalog entry (the same rule
  // `resolveLocalModelId`, `reasoning-provider.ts`, applies at runtime) and
  // the draft is answering locally at all; an ordinary Gemini override on a
  // profile that is not confidential never triggers this note.
  const selectedProfile = isQuick
    ? undefined
    : profiles.find((profile) => profile.slug === draft.profileSlug);
  const profileLocalOverrideEntry = selectedProfile?.model
    ? llmCatalogEntry(selectedProfile.model)
    : null;
  const profilePinsLocalModel =
    draft.settings.reasoningMode === "local-llama" && profileLocalOverrideEntry !== null;
  // Same override, independent of the draft's current side: a profile that
  // names a real local model keeps answers on this Mac regardless of what
  // "Answers run on" is currently set to, so Cloud must be disabled — with
  // this reason — whether or not the draft happens to be on Cloud already.
  const profileForcesLocal = profileLocalOverrideEntry !== null;
  // D13: a confidential profile is forced to `local-llama` at runtime
  // (`resolveReasoningMode`), so Cloud is just as unreachable for it — and the
  // reason shown is the confidentiality, not a model override.
  const cloudBlockedReason: MessageKey | undefined = selectedProfile?.confidential
    ? "home.cloudProfileConfidential"
    : profileForcesLocal
      ? "home.cloudProfileOverride"
      : undefined;

  // P2-c (review): the draft's own selected model, whether or not
  // `llmModels.list()` currently reports it as ready to run — falls back to
  // the catalog default so the Answers select's value is never an id for
  // which no option exists at all.
  const selectedLocalModelId = draft.settings.localReasoningModelId ?? DEFAULT_LLM_MODEL_ID;
  const runnableLocalModels = localModels.filter((model) => isRunnable(model.entry));
  const selectedLocalModelIsRendered = runnableLocalModels.some(
    (model) => model.entry.id === selectedLocalModelId,
  );
  const selectedLocalModelState = localModels.find(
    (model) => model.entry.id === selectedLocalModelId,
  );
  const selectedLocalModelReady = selectedLocalModelState?.ready === true;

  // Start waits for real readiness — the setup wizard lets a person continue
  // past a missing permission or download on the promise that this gate
  // exists. Read live: the OS permission state (re-checked on focus) and
  // the transcription checkpoint, never a saved preference. Unknown is
  // "checking", not "ready".
  const permissions = usePermissionStatuses();
  const startBlockedKey: MessageKey | null = (() => {
    const { microphone, screen } = permissions.statuses;
    const mode = selectedTranscription?.mode;
    const modelLoading = mode !== undefined && engineInstalled(mode) === null;
    if (microphone === undefined || screen === undefined || modelLoading) {
      return "home.startBlockedChecking";
    }
    if (microphone !== "granted") return "home.startBlockedMicrophone";
    if (screen !== "granted") return "home.startBlockedScreen";
    const model = mode !== undefined ? transcriptionModelFor(mode) : null;
    if (model && !model.onDisk) return "home.startBlockedModel";
    if (model && !model.engineReady) return "home.startBlockedEngine";
    return null;
  })();

  const handleStart = async (): Promise<void> => {
    if ((!isQuick && !draft.profileSlug) || starting || startBlockedKey !== null) return;
    // A mode no engine implements (`gemini-live`) never starts a session —
    // main refuses it too; this says why before the round trip.
    if (!isImplementedTranscriptionMode(draft.settings.transcriptionMode)) {
      setRefusal(t("home.transcriptNotBuiltRefusal"));
      return;
    }
    setRefusal(null);
    setStarting(true);
    try {
      let slug = draft.profileSlug;
      if (isQuick) {
        // The reserved empty profile a quick call runs on (`QUICK_CALL_SLUG`):
        // created on first use, and an already-existing one is exactly what we want.
        const created = await createProfile({ name: QUICK_CALL_NAME });
        if (!created.ok && created.error.kind !== "collision") {
          setRefusal(t("home.quickCallFailed", { message: created.error.message }));
          return;
        }
        slug = QUICK_CALL_SLUG;
      }
      await start(slug, {
        ...draft.settings,
        captureDisplayId: effectiveDisplayId || null,
      });
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>
            {/* Yui, idle, next to the page's own heading — the app's first
                brand moment after the sidebar's. */}
            <YuiFace className={styles.titleFace} size={32} state="idle" />
            {noProfiles ? t("home.titleFirst") : t("home.titleMany")}
          </h1>
          <p className={styles.description}>
            {noProfiles ? t("home.descriptionFirst") : t("home.descriptionMany")}
          </p>
          {/* `useSession().start` swallows a failed `session:start` into
              `error` (session-context.tsx) — without this the button would
              simply re-enable itself and say nothing, which is the worst
              possible answer on the app's primary action. No message key: the
              text is whatever main actually reported, never copy invented here. */}
          {error && <p className={styles.error}>{error}</p>}
          {refusal && <p className={styles.error}>{refusal}</p>}
        </div>
        {/* The one primary action on the screen, and the only place on this
            page the brand fill appears. No key chord beside it: there is no
            global binding for Start yet, and a `<kbd>` for a shortcut that
            does not exist would be the interface lying. */}
        <div className={styles.startColumn}>
          <Button
            type="button"
            variant="primary"
            className={styles.startButton}
            disabled={
              profilesLoading ||
              (!isQuick && !draft.profileSlug) ||
              starting ||
              startBlockedKey !== null
            }
            aria-describedby={startBlockedKey !== null ? "home-start-blocked" : undefined}
            onClick={() => void handleStart()}
          >
            <Play className={styles.startIcon} aria-hidden="true" />
            {starting ? t("home.starting") : isQuick ? t("home.quickCallStart") : t("home.start")}
          </Button>
          {/* What is missing and how to fix it, beside the Start it disables. */}
          {startBlockedKey !== null && (
            <p
              className={styles.startBlocked}
              id="home-start-blocked"
              data-testid="home-start-blocked"
            >
              {t(startBlockedKey)}
              {startBlockedKey !== "home.startBlockedChecking" && (
                <>
                  {" · "}
                  <button type="button" className={styles.link} onClick={onOpenSetup}>
                    {t("home.fixInSetup")}
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      </header>

      <div className={styles.body}>
        <div className={styles.mainColumn}>
          {!profilesLoading && (
            <ProfilePicker
              profiles={orderedProfiles}
              lastUsedText={lastUsedText}
              selected={selection}
              onSelect={(next) => {
                if (next === QUICK_SELECTION) {
                  setQuickPicked(true);
                  return;
                }
                setQuickPicked(false);
                draft.setProfileSlug(next);
              }}
              onCreateProfile={() => onOpenProfiles({ create: true })}
            />
          )}
          {!isQuick && summary && (
            <p className={styles.profileSummary}>
              {t("home.profileSummary", { notes: summary.notes, items: summary.items })}
            </p>
          )}
          <section className={styles.card} aria-label={t("home.title")}>
            <SettingRow
              label={t("home.runsOn")}
              control={
                <Segmented<ReasoningMode>
                  ariaLabel={t("home.runsOn")}
                  value={draft.settings.reasoningMode}
                  onChange={draft.setReasoningMode}
                  options={[
                    { value: "local-llama", label: t("home.thisMac") },
                    {
                      // "Cloud" keeps whichever cloud provider the draft
                      // already names; the Answers list below picks between
                      // them (ADR-0030, ADR-0031).
                      value: cloudModeOf(draft.settings.reasoningMode) ?? "gemini",
                      label: t("home.cloud"),
                      // A profile that names a real local model keeps
                      // answers on this Mac no matter what this row says
                      // (ADR-0015 "Model precedence") — Cloud stays
                      // reachable in the UI only when it could actually run.
                      disabled: cloudBlockedReason !== undefined,
                      note: cloudBlockedReason ? t(cloudBlockedReason) : undefined,
                    },
                  ]}
                />
              }
              // What is true for the side that is actually selected — This
              // Mac says nothing leaves the machine, Cloud says transcription
              // still stays local while the answer provider sees the
              // transcript and attached context.
              note={t(ANSWERS_RUN_ON_HINT_KEY[draft.settings.reasoningMode])}
            />

            {/* Transcript and Answers are two purchases — streaming and
                latency-bound versus bursty and quality-bound — so they stay
                two rows with their own copy, never one "AI model". */}
            <SettingRow
              label={t("home.transcriptModel")}
              control={
                <Select
                  className={styles.select}
                  aria-label={t("home.transcriptModel")}
                  value={selectedTranscription?.value ?? ""}
                  onChange={(event) => {
                    const next = parseTranscriptionValue(event.target.value);
                    if (next) draft.setTranscription(next.mode);
                  }}
                >
                  {/* Engine and model as one option, because they are one
                      decision: "Whisper" alone does not say whether this
                      session hears 99 languages or only English. An engine
                      whose runtime is missing still appears, saying so, but
                      never first (ADR-0018). */}
                  {transcriptionOptionsByAvailability(engineInstalled).map((option) => {
                    const installed = engineInstalled(option.mode);
                    // "Local model (Parakeet)" — what it is, then which one.
                    const label = t("home.transcriptLocalModel", {
                      engine: t(TRANSCRIPTION_ENGINE_KEYS[option.mode]),
                    });
                    return (
                      <option key={option.value} value={option.value}>
                        {installed === false
                          ? `${label} — ${t("home.transcriptNotInstalled")}`
                          : label}
                      </option>
                    );
                  })}
                  <option value={"gemini-live" satisfies TranscriptionMode} disabled>
                    {`${t("home.transcriptGeminiLive")} — ${t("home.notBuilt")}`}
                  </option>
                </Select>
              }
              note={
                missingTranscriptionModel ? (
                  <>
                    {t("home.transcriptModelMissing")}
                    <ModelDownloadPanel
                      model={missingTranscriptionModel}
                      pending={transcriptionDownloadPending}
                      error={transcriptionDownloadError}
                      onDownload={() => downloadTranscriptionModel(missingTranscriptionModel.id)}
                      onCancel={() =>
                        cancelTranscriptionModelDownload(missingTranscriptionModel.id)
                      }
                    />
                  </>
                ) : selectedTranscription ? (
                  // Catalog facts only — size, language coverage, and where
                  // the work happens. Never "better" or "recommended".
                  // The checkpoint goes here rather than in the label: it is
                  // the detail that answers "which one", beside size and
                  // language coverage.
                  `${selectedTranscription.label} · ${formatModelSize(selectedTranscription.bytes)} · ${describeCoverage(selectedTranscription, t, HOME_COVERAGE_KEYS)} · ${t("home.transcriptModelHint")}`
                ) : (
                  t("home.transcriptModelHint")
                )
              }
            />

            <SettingRow
              label={t("home.answerModel")}
              control={
                <Select
                  className={styles.select}
                  aria-label={t("home.answerModel")}
                  value={
                    cloudModeOf(draft.settings.reasoningMode) ??
                    localAnswerValue(selectedLocalModelId)
                  }
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next === GEMINI_ANSWER_VALUE) draft.setReasoningMode("gemini");
                    else if (next === OPENAI_ANSWER_VALUE) draft.setReasoningMode("openai");
                    else if (next === ANTHROPIC_ANSWER_VALUE) draft.setReasoningMode("anthropic");
                    else if (next.startsWith(LOCAL_ANSWER_PREFIX))
                      draft.setLocalReasoningModel(next.slice(LOCAL_ANSWER_PREFIX.length));
                  }}
                >
                  {/* "Answers run on" (above) decides the side; this list
                      only names what runs on that side, never both — picking
                      Cloud shows Gemini, picking This Mac shows the local
                      catalog, so the two rows cannot disagree about where a
                      session answers. */}
                  {draft.settings.reasoningMode === "local-llama" ? (
                    <>
                      {/* Every verified local model, by name and tier. One
                          that is not installed stays visible and selectable,
                          saying so — picking it surfaces the download panel
                          below instead of hiding the option or refusing the
                          choice. */}
                      {runnableLocalModels.map(({ entry, ready }) => {
                        const tier = entry.tier ? ` · ${t(ANSWER_TIER_KEYS[entry.tier])}` : "";
                        const label = `${t("home.answerLocalOption", { model: entry.id })}${tier}`;
                        return (
                          <option key={entry.id} value={localAnswerValue(entry.id)}>
                            {ready ? label : `${label} — ${t("home.answerLocalNotReady")}`}
                          </option>
                        );
                      })}
                      {/* P2-c (review): the draft's own selection (e.g.
                          seeded from an unverified Settings default) may not
                          be among the runnable options above — rendering it
                          anyway, disabled, keeps the select honest about
                          what the draft actually says instead of silently
                          showing a different model than the one that will
                          run. */}
                      {!selectedLocalModelIsRendered && (
                        <option value={localAnswerValue(selectedLocalModelId)} disabled>
                          {`${t("home.answerLocalOption", { model: selectedLocalModelState?.entry.id ?? selectedLocalModelId })} — ${t("home.answerLocalNotReady")}`}
                        </option>
                      )}
                    </>
                  ) : (
                    <>
                      <option value={OPENAI_ANSWER_VALUE}>{t("home.answerOpenai")}</option>
                      <option value={ANTHROPIC_ANSWER_VALUE}>{t("home.answerAnthropic")}</option>
                      <option value={GEMINI_ANSWER_VALUE}>{t("home.answerGemini")}</option>
                    </>
                  )}
                </Select>
              }
              // Spec §5.3: no key for the provider → the note becomes the
              // way to add one. The session still starts without it; only
              // the asks would fail, and that is said here, before Start.
              // P2-b: a profile's own local `model:` override beats this
              // note entirely — it says what will actually answer,
              // regardless of what the draft's own selection looks like.
              // P2-c: short of that, an installed-but-not-ready selection
              // gets its own note, same pattern as the no-Gemini-key one —
              // Start stays enabled either way; a session still transcribes.
              note={
                profilePinsLocalModel ? (
                  t("home.answerModelProfileOverride", {
                    model: profileLocalOverrideEntry?.id ?? "",
                  })
                ) : draft.settings.reasoningMode === "anthropic" && anthropicHasKey === false ? (
                  <>
                    {t("home.answerNoAnthropicKey")}{" "}
                    <Button
                      type="button"
                      variant="secondary"
                      className={styles.addKeyButton}
                      onClick={() => onOpenSettings("anthropicKey")}
                    >
                      {t("home.answerAddKey")}
                    </Button>
                  </>
                ) : draft.settings.reasoningMode === "openai" && openaiHasKey === false ? (
                  <>
                    {t("home.answerNoOpenaiKey")}{" "}
                    <Button
                      type="button"
                      variant="secondary"
                      className={styles.addKeyButton}
                      onClick={() => onOpenSettings("openaiKey")}
                    >
                      {t("home.answerAddKey")}
                    </Button>
                  </>
                ) : draft.settings.reasoningMode === "gemini" && geminiHasKey === false ? (
                  <>
                    {t("home.answerNoKey")}{" "}
                    <Button
                      type="button"
                      variant="secondary"
                      className={styles.addKeyButton}
                      onClick={() => onOpenSettings("geminiKey")}
                    >
                      {t("home.answerAddKey")}
                    </Button>
                  </>
                ) : draft.settings.reasoningMode === "local-llama" &&
                  selectedLocalModelState &&
                  isRunnable(selectedLocalModelState.entry) &&
                  !selectedLocalModelReady ? (
                  <>
                    {!selectedLocalModelState.onDisk && t("home.answerModelNotInstalled")}
                    <LlmDownloadPanel
                      model={selectedLocalModelState}
                      pending={downloadPendingIds.has(selectedLocalModelState.entry.id)}
                      error={downloadErrors[selectedLocalModelState.entry.id] ?? null}
                      onDownload={() => downloadLocalModel(selectedLocalModelState.entry.id)}
                      onCancel={() => cancelLocalModelDownload(selectedLocalModelState.entry.id)}
                    />
                  </>
                ) : draft.settings.reasoningMode === "local-llama" && !selectedLocalModelReady ? (
                  t("home.answerModelNotInstalled")
                ) : (
                  t("home.answerModelHint")
                )
              }
            />
          </section>

          <section className={styles.card} aria-label={t("home.captureTitle")}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardHeaderTitle}>{t("home.captureTitle")}</h2>
              <button type="button" className={styles.link} onClick={() => onOpenSettings()}>
                {t("home.changeDefaults")}
              </button>
            </div>

            <CaptureRow
              label={t("home.audio")}
              // A consequence, stated plainly and only while it applies — never
              // a red "may cause unexpected behavior".
              hint={
                draft.settings.audioMode === "microphone"
                  ? t("home.audioMicrophoneNote")
                  : undefined
              }
              control={
                <Segmented<AudioMode>
                  ariaLabel={t("home.audio")}
                  value={draft.settings.audioMode}
                  onChange={draft.setAudioMode}
                  options={[
                    // Short labels: the three sit in one 220px control, and
                    // the row's own label already says "Audio".
                    { value: "microphone", label: t("home.audioMicrophone") },
                    { value: "system", label: t("home.audioSystem") },
                    { value: "both", label: t("home.audioBoth") },
                  ]}
                />
              }
            />

            <CaptureRow
              label={t("home.screen")}
              control={
                <Select
                  className={styles.select}
                  aria-label={t("home.screen")}
                  value={effectiveDisplayId}
                  onChange={(event) => draft.setCaptureDisplayId(event.target.value || null)}
                >
                  {displays.map((display) => (
                    <option key={display.id} value={display.id}>
                      {display.label}
                    </option>
                  ))}
                </Select>
              }
            />

            <CaptureRow
              label={t("home.language")}
              // What the *chosen* engine does with language, not a blanket
              // claim. An engine that picks the language itself is not locked
              // to anything, and telling its user "English only, Spanish comes
              // next" would describe a constraint the engine does not have.
              hint={
                selectedTranscription?.detectsLanguage
                  ? t("home.languageAutomaticHint", {
                      model: selectedTranscription.label,
                      count: String(selectedTranscription.languages.length),
                    })
                  : t("home.languageHint")
              }
              control={
                <Select
                  className={styles.select}
                  aria-label={t("home.language")}
                  // Decorative on both branches — there is one thing to pick
                  // either way — but it must not say "English" for an engine
                  // that was never told English and may not answer in it.
                  value={selectedTranscription?.detectsLanguage ? "auto" : TRANSCRIPTION_LANGUAGE}
                  onChange={() => {}}
                >
                  {selectedTranscription?.detectsLanguage ? (
                    <option value="auto">{t("home.languageAutomatic")}</option>
                  ) : (
                    <option value={TRANSCRIPTION_LANGUAGE}>{t("home.languageEnglish")}</option>
                  )}
                </Select>
              }
            />
          </section>
        </div>

        <aside className={styles.side} aria-label={t("home.resumeTitle")}>
          <div className={styles.sideHeader}>
            <h2 className={styles.sideTitle}>{t("home.resumeTitle")}</h2>
            <button type="button" className={styles.link} onClick={() => onOpenHistory()}>
              {t("home.resumeAll")}
            </button>
          </div>

          {resumable.length === 0 ? (
            <p className={styles.resumeEmpty}>{t("home.resumeEmpty")}</p>
          ) : (
            resumable.map((session) => (
              <button
                key={session.sessionId}
                type="button"
                className={styles.resumeCard}
                onClick={() => onOpenHistory(session.sessionId)}
              >
                <span className={styles.resumeTitle}>{profileName(session.profileSlug)}</span>
                <span className={styles.resumeMeta}>
                  {formatSessionDate(locale, session.startedAt)}
                  {" · "}
                  {t("home.resumeMinutes", {
                    minutes: sessionMinutes(
                      session.startedAt,
                      session.endedAt ?? session.startedAt,
                    ),
                  })}
                </span>
              </button>
            ))
          )}

          {/* What pressing Start will do, stated where the person decides to
              trust it. The second line is the product's core promise; it is
              the truth even in the one case it is not — the debug override
              that makes the windows capturable says so here. */}
          <div className={styles.confirmations}>
            <p className={styles.confirmation}>
              <Monitor className={styles.confirmationIcon} aria-hidden="true" />
              <span>
                {effectiveDisplay
                  ? t("home.opensOn", { display: effectiveDisplay.label })
                  : t("home.opensOnPrimary")}
              </span>
            </p>
            <p className={styles.confirmation} data-exposed={captureVisible || undefined}>
              {captureVisible ? (
                <ShieldOff className={styles.confirmationIcon} aria-hidden="true" />
              ) : (
                <ShieldCheck className={styles.confirmationIcon} aria-hidden="true" />
              )}
              <span>{t(captureVisible ? "home.visibleToCapture" : "home.hiddenFromCapture")}</span>
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

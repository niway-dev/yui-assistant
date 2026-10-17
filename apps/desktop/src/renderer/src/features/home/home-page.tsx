import { useCallback, useEffect, useMemo, useState } from "react";
import { type MessageKey, useLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  AudioLines,
  Lock,
  Monitor,
  Plus,
  ShieldCheck,
  ShieldOff,
  TriangleAlert,
  Zap,
} from "lucide-react";
import {
  DEFAULT_LLM_MODEL_ID,
  isImplementedTranscriptionMode,
  llmCatalogEntry,
  type AudioMode,
  type CaptureDisplayOption,
  type ReasoningMode,
  QUICK_CALL_NAME,
  QUICK_CALL_SLUG,
  transcriptionOptionFor,
} from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { usePermissionStatuses } from "@renderer/features/onboarding/use-permission-statuses";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { useSession } from "@renderer/features/session/session-context";
import { RecentThreads } from "@renderer/features/threads/recent-threads";
import {
  orderThreadsByActivity,
  splitCallsByThread,
} from "@renderer/features/threads/thread-calls";
import {
  NO_THREAD,
  ThreadLaunchField,
  type ThreadChoice,
} from "@renderer/features/threads/thread-launch-field";
import { useMeetingThreads } from "@renderer/features/threads/use-meeting-threads";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import { YuiFace } from "@renderer/ui/yui-face";
import { BringPanel, type BringSnapshot } from "./bring-panel";
import { checklistLines } from "./checklist-lines";
import styles from "./home.module.css";
import { lastUsedByProfile, orderByRecent } from "./profile-order";
import { formatSessionDate } from "./session-meta";
import { useSessionDraft } from "./use-session-draft";

export interface HomePageProps {
  /** "Change in Settings" and "Add a key": Settings, landing on the named row when one is given. */
  onOpenSettings: (section?: "geminiKey" | "openaiKey" | "anthropicKey") => void;
  /** History, with that session already open when one is named. */
  onOpenHistory: (sessionId?: string) => void;
  /** "New profile", "Edit profile" and "Create your first profile": the Profiles page, with its create form already open when `create` is set. */
  onOpenProfiles: (options?: { create?: boolean }) => void;
  /** "Fix in setup", beside a Start that is not ready: the setup wizard, opened as a replay (Settings' "Run setup again"). */
  onOpenSetup: () => void;
  /** History's "Continue thread": preselect this thread and its default help. Applied once per `nonce`. */
  launchRequest?: { threadId: string; nonce: number } | null;
}

/** The Help select's value for the quick call: not a profile slug. */
const QUICK_SELECTION = "quick";

const AUDIO_SUMMARY_KEYS = {
  microphone: "home.audioSummaryMicrophone",
  system: "home.audioSummarySystem",
  both: "home.audioSummaryBoth",
} as const satisfies Record<AudioMode, MessageKey>;

const CLOUD_PROVIDER_KEYS = {
  gemini: "home.answerGemini",
  openai: "home.answerOpenai",
  anthropic: "home.answerAnthropic",
} as const satisfies Record<Exclude<ReasoningMode, "local-llama">, MessageKey>;

/**
 * Home — "Start a call" (Claude Design "App 1 Home v2", 2026-10-16).
 *
 * Two panes. The left one chooses: a quick call that starts at once, or a
 * profile chip that selects the help for the call. The right one, "Before
 * you start", states what the call will run with — the help, where answers
 * run and why, what the profile brings — and holds Start in a footer that
 * never scrolls away.
 *
 * The design's thread controls (recent threads, the Thread select, carried
 * commitments, preparation) are not drawn: a thread entity does not exist
 * yet (ADR-0048, `docs/specs/2026-10-16-profiles-threads-and-session-launch.md`).
 * Neither is its per-call "Change" of where answers run: since ADR-0018 every
 * capture and engine choice writes the stored defaults, so the only honest
 * place to change one is Settings.
 */
export function HomePage({
  onOpenSettings,
  onOpenHistory,
  onOpenProfiles,
  onOpenSetup,
  launchRequest = null,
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
  // Meeting threads (ADR-0050): the Thread field, Recent threads, and the
  // profile shortcuts. `threadExplicit` is set once the person chose a thread
  // (the select, Continue): from then on picking another help keeps the
  // destination (spec §2 rule 1); until then a profile's default thread
  // follows the profile.
  const { threads, profileDefaults } = useMeetingThreads();
  const [threadChoice, setThreadChoice] = useState<ThreadChoice>(NO_THREAD);
  const [threadExplicit, setThreadExplicit] = useState(false);

  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [bring, setBring] = useState<BringSnapshot | null>(null);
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

  const { models: localModels } = useLlmDownloads();
  const { installed: engineInstalled, modelFor: transcriptionModelFor } = useTranscriptionEngines();
  const [hasKey, setHasKey] = useState<Partial<Record<ReasoningMode, boolean>>>({});
  useEffect(() => {
    void Promise.all([
      window.api.credentials.geminiHasKey(),
      window.api.credentials.openaiHasKey(),
      window.api.credentials.anthropicHasKey(),
    ]).then(([gemini, openai, anthropic]) => setHasKey({ gemini, openai, anthropic }));
  }, []);

  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
  }, []);

  const noProfiles = !profilesLoading && profiles.length === 0;
  const isQuick = quickPicked || noProfiles;
  const selection = isQuick ? QUICK_SELECTION : draft.profileSlug;

  // What the selected profile brings: its checklist lines and note names.
  useEffect(() => {
    let cancelled = false;
    if (isQuick || !draft.profileSlug) {
      setBring(null);
      return;
    }
    void window.api.profiles.get(draft.profileSlug).then((snapshot) => {
      if (cancelled || !snapshot) return;
      setBring({
        checklist: checklistLines(snapshot.checklist.text),
        notes: snapshot.notes.map((note) => note.filename),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [draft.profileSlug, isQuick]);

  const lastUsed = useMemo(() => lastUsedByProfile(sessions), [sessions]);
  const orderedProfiles = useMemo(() => orderByRecent(profiles, lastUsed), [profiles, lastUsed]);
  const { byThread } = useMemo(() => splitCallsByThread(sessions, threads), [sessions, threads]);
  const recentThreads = useMemo(
    () => orderThreadsByActivity(threads, byThread),
    [threads, byThread],
  );
  const profileNameOf = useCallback(
    (slug: string | null): string =>
      profiles.find((profile) => profile.slug === slug)?.name ?? t("home.quickCall"),
    [profiles, t],
  );

  /** Continue thread: the thread as destination, its default help preselected. */
  const continueThread = useCallback(
    (threadId: string): void => {
      const thread = threads.find((candidate) => candidate.id === threadId);
      if (!thread) return;
      const help = thread.defaultProfileSlug;
      if (help && profiles.some((profile) => profile.slug === help)) {
        setQuickPicked(false);
        setProfileSlug(help);
      } else {
        setQuickPicked(true);
      }
      setThreadChoice({ kind: "existing", threadId });
      setThreadExplicit(true);
    },
    [threads, profiles, setProfileSlug],
  );

  // History's Continue thread lands here once the threads are loaded.
  const [appliedLaunch, setAppliedLaunch] = useState<number | null>(null);
  useEffect(() => {
    if (!launchRequest || appliedLaunch === launchRequest.nonce) return;
    if (!threads.some((thread) => thread.id === launchRequest.threadId)) return;
    continueThread(launchRequest.threadId);
    setAppliedLaunch(launchRequest.nonce);
  }, [launchRequest, appliedLaunch, threads, continueThread]);

  const selectedProfile = isQuick
    ? undefined
    : profiles.find((profile) => profile.slug === draft.profileSlug);
  const lastCallAt = selectedProfile ? lastUsed.get(selectedProfile.slug) : undefined;

  const primaryDisplay = displays.find((display) => display.isPrimary) ?? displays[0];
  const effectiveDisplayId = draft.settings.captureDisplayId ?? primaryDisplay?.id ?? "";
  const effectiveDisplay = displays.find((display) => display.id === effectiveDisplayId);

  // Where answers will really run for this call. A confidential profile, or
  // one that names a local model, keeps answers on this Mac whatever the
  // default says (D13, ADR-0015 "Model precedence") — the Answers card says
  // so, and why.
  const profileLocalModel = selectedProfile?.model ? llmCatalogEntry(selectedProfile.model) : null;
  const profileForcesLocal = !!selectedProfile?.confidential || profileLocalModel !== null;
  const answersLocal = draft.settings.reasoningMode === "local-llama" || profileForcesLocal;
  const localModelId =
    profileLocalModel?.id ?? draft.settings.localReasoningModelId ?? DEFAULT_LLM_MODEL_ID;
  const answersSummary = answersLocal
    ? t("home.answersOnThisMac", { model: localModelId })
    : t("home.answersInCloud", {
        provider: t(
          CLOUD_PROVIDER_KEYS[draft.settings.reasoningMode as keyof typeof CLOUD_PROVIDER_KEYS],
        ),
      });
  const answersWhyKey: MessageKey = selectedProfile?.confidential
    ? "home.answersWhyConfidential"
    : profileLocalModel !== null
      ? "home.answersWhyProfileModel"
      : "home.answersWhyDefault";

  const helpHint: string = (() => {
    if (!selectedProfile) return t("home.helpQuickHint");
    const kind = selectedProfile.confidential
      ? t("home.helpConfidentialHint")
      : profileLocalModel
        ? t("home.helpLocalModelHint", { model: profileLocalModel.id })
        : t("home.helpDefaultHint");
    return lastCallAt
      ? `${kind} · ${t("home.lastUsed", { date: formatSessionDate(locale, lastCallAt) })}`
      : kind;
  })();

  // A missing key or a local model that is not on disk does not stop a call
  // (it still transcribes), but every Ask would fail — say it before Start.
  const answerWarning: {
    key: MessageKey;
    section?: "geminiKey" | "openaiKey" | "anthropicKey";
  } | null = (() => {
    if (answersLocal) {
      const state = localModels.find((model) => model.entry.id === localModelId);
      return state && !state.ready ? { key: "home.answerModelNotInstalled" } : null;
    }
    const mode = draft.settings.reasoningMode;
    if (hasKey[mode] !== false) return null;
    if (mode === "openai") return { key: "home.answerNoOpenaiKey", section: "openaiKey" };
    if (mode === "anthropic") return { key: "home.answerNoAnthropicKey", section: "anthropicKey" };
    return { key: "home.answerNoKey", section: "geminiKey" };
  })();

  // Start waits for real readiness — the setup wizard lets a person continue
  // past a missing permission or download on the promise that this gate
  // exists. Read live: the OS permission state (re-checked on focus) and the
  // transcription checkpoint, never a saved preference. Unknown is
  // "checking", not "ready".
  const permissions = usePermissionStatuses();
  const selectedTranscription = transcriptionOptionFor(draft.settings.transcriptionMode, undefined);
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

  const ready = !profilesLoading && !starting && startBlockedKey === null;
  const canStart =
    ready &&
    (isQuick || !!draft.profileSlug) &&
    !(threadChoice.kind === "new" && threadChoice.name.trim() === "");

  /**
   * Starts the call with the current selection, or — `asQuick` — as a quick
   * call whatever is selected: the "Quick call" card starts at once.
   */
  const handleStart = useCallback(
    async (asQuick = false): Promise<void> => {
      const quick = asQuick || isQuick;
      if (!ready || (!quick && !draft.profileSlug)) return;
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
        if (quick) {
          // The reserved empty profile a quick call runs on (`QUICK_CALL_SLUG`):
          // created on first use, and an already-existing one is exactly what we want.
          const created = await createProfile({ name: QUICK_CALL_NAME });
          if (!created.ok && created.error.kind !== "collision") {
            setRefusal(t("home.quickCallFailed", { message: created.error.message }));
            return;
          }
          slug = QUICK_CALL_SLUG;
        }
        // The quick call card is General help and no thread, whatever is
        // selected (spec §2). Otherwise the Thread field decides; a new
        // thread is created now, remembering this help as its default.
        let threadId: string | null = null;
        if (!asQuick && threadChoice.kind === "existing") threadId = threadChoice.threadId;
        if (!asQuick && threadChoice.kind === "new") {
          const created = await window.api.meetingThreads.create({
            name: threadChoice.name,
            defaultProfileSlug: quick ? null : slug,
          });
          if (!created.ok) {
            setRefusal(created.error.message);
            return;
          }
          threadId = created.value.id;
          setThreadChoice({ kind: "existing", threadId });
        }
        await start(
          slug,
          {
            ...draft.settings,
            captureDisplayId: effectiveDisplayId || null,
          },
          threadId ? { threadId } : undefined,
        );
      } finally {
        setStarting(false);
      }
    },
    [
      ready,
      createProfile,
      draft.profileSlug,
      draft.settings,
      effectiveDisplayId,
      isQuick,
      start,
      t,
      threadChoice,
    ],
  );

  // ⌘⏎ (Ctrl+Enter elsewhere) starts the call from anywhere on Home — the
  // chord printed on the button. Window-local, not a global shortcut.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      void handleStart();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleStart]);

  const selectProfile = (next: string): void => {
    // Until a thread was chosen, the profile's default thread (a shortcut)
    // follows the help; after, the destination stays put (spec §2 rule 1).
    if (!threadExplicit) {
      const shortcut = next === QUICK_SELECTION ? undefined : profileDefaults[next];
      setThreadChoice(shortcut ? { kind: "existing", threadId: shortcut } : NO_THREAD);
    }
    if (next === QUICK_SELECTION) {
      setQuickPicked(true);
      return;
    }
    setQuickPicked(false);
    draft.setProfileSlug(next);
  };

  const blockedIsWarning =
    startBlockedKey !== null && startBlockedKey !== "home.startBlockedChecking";
  const helpName = selectedProfile?.name ?? t("home.quickCall");

  return (
    <div className={styles.page}>
      <div className={styles.choose}>
        <header className={styles.header}>
          <h1 className={styles.title}>{t("home.startTitle")}</h1>
          <p className={styles.description}>{t("home.startDescription")}</p>
        </header>

        <button
          type="button"
          className={styles.quickCard}
          disabled={!ready}
          onClick={() => {
            setQuickPicked(true);
            void handleStart(true);
          }}
        >
          <span className={styles.quickIcon} aria-hidden="true">
            <Zap />
          </span>
          <span className={styles.quickText}>
            <span className={styles.quickName}>{t("home.quickCall")}</span>
            <span className={styles.quickMeta}>{t("home.quickCallMeta")}</span>
          </span>
          <span className={styles.quickAction}>{t("home.quickCallStartNow")}</span>
        </button>

        <RecentThreads
          threads={recentThreads}
          callCount={(threadId) => byThread.get(threadId)?.length ?? 0}
          profileName={profileNameOf}
          onContinue={(thread) => continueThread(thread.id)}
          onOpenHistory={() => onOpenHistory()}
        />

        <section className={styles.section} aria-labelledby="home-profiles-heading">
          <h2 id="home-profiles-heading" className={styles.kicker}>
            {t("home.startWithProfile")}
          </h2>
          {noProfiles && <p className={styles.sectionHint}>{t("home.noProfilesYet")}</p>}
          {!profilesLoading && (
            <div className={styles.chips} role="group" aria-label={t("home.startWithProfile")}>
              {orderedProfiles.map((profile) => (
                <button
                  key={profile.slug}
                  type="button"
                  className={styles.chip}
                  aria-pressed={selection === profile.slug}
                  onClick={() => selectProfile(profile.slug)}
                >
                  {profile.confidential && (
                    <Lock
                      className={styles.chipIcon}
                      aria-label={t("profiles.confidentialBadge")}
                    />
                  )}
                  {profile.name}
                </button>
              ))}
              <button
                type="button"
                className={`${styles.chip} ${styles.chipNew}`}
                onClick={() => onOpenProfiles({ create: true })}
              >
                <Plus className={styles.chipIcon} aria-hidden="true" />
                {noProfiles ? t("home.createFirstProfile") : t("home.newProfileCard")}
              </button>
            </div>
          )}
        </section>
      </div>

      <aside className={styles.aside} aria-label={t("home.beforeYouStart")}>
        <div className={styles.asideBody}>
          <h2 className={styles.kicker}>{t("home.beforeYouStart")}</h2>

          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="home-help">
              {t("home.help")}
            </label>
            <Select
              id="home-help"
              className={styles.select}
              value={selection}
              disabled={profilesLoading}
              onChange={(event) => selectProfile(event.target.value)}
            >
              <option value={QUICK_SELECTION}>{t("home.quickCall")}</option>
              {orderedProfiles.map((profile) => (
                <option key={profile.slug} value={profile.slug}>
                  {profile.name}
                </option>
              ))}
            </Select>
            <p className={styles.fieldHint}>{helpHint}</p>
          </div>

          <ThreadLaunchField
            threads={recentThreads}
            value={threadChoice}
            helpSlug={isQuick ? null : draft.profileSlug}
            profileName={profileNameOf}
            disabled={profilesLoading}
            onChange={(next) => {
              setThreadChoice(next);
              setThreadExplicit(next.kind !== "none");
            }}
          />

          <div className={styles.answers}>
            <div className={styles.answersHead}>
              <span
                className={styles.answersDot}
                data-where={answersLocal ? "local" : "cloud"}
                aria-hidden="true"
              />
              <span className={styles.answersLabel}>{answersSummary}</span>
              <button type="button" className={styles.link} onClick={() => onOpenSettings()}>
                {t("home.changeInSettings")}
              </button>
            </div>
            <p className={styles.answersWhy}>{t(answersWhyKey)}</p>
            {profileForcesLocal && draft.settings.reasoningMode !== "local-llama" && (
              <span className={styles.overrideChip}>{t("home.profileAnswersLocal")}</span>
            )}
          </div>

          {isQuick ? (
            <div className={styles.quickNote}>
              <p>{t("home.quickCallNote")}</p>
            </div>
          ) : (
            bring && (
              <BringPanel
                snapshot={bring}
                lastCallText={lastCallAt ? formatSessionDate(locale, lastCallAt) : null}
                onEditProfile={() => onOpenProfiles()}
              />
            )
          )}

          {answerWarning && (
            <div className={styles.alert} role="note" data-testid="home-answer-warning">
              <TriangleAlert className={styles.alertIcon} aria-hidden="true" />
              <div className={styles.alertBody}>
                <p className={styles.alertText}>{t(answerWarning.key)}</p>
                <button
                  type="button"
                  className={styles.alertAction}
                  onClick={() => onOpenSettings(answerWarning.section)}
                >
                  {answerWarning.section ? t("home.answerAddKey") : t("home.openSettings")}
                </button>
              </div>
            </div>
          )}

          {blockedIsWarning && (
            <div
              className={styles.alert}
              role="note"
              id="home-start-blocked"
              data-testid="home-start-blocked"
            >
              <TriangleAlert className={styles.alertIcon} aria-hidden="true" />
              <div className={styles.alertBody}>
                <p className={styles.alertText}>{t(startBlockedKey)}</p>
                <button type="button" className={styles.alertAction} onClick={onOpenSetup}>
                  {t("home.fixInSetup")}
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <p className={styles.destination}>
            {t("threads.destination", {
              help: helpName,
              thread:
                threadChoice.kind === "existing"
                  ? (threads.find((thread) => thread.id === threadChoice.threadId)?.name ??
                    t("threads.notInThread"))
                  : threadChoice.kind === "new"
                    ? threadChoice.name.trim() || t("threads.newThread")
                    : t("threads.notInThread"),
              answers: answersLocal ? t("home.answersShortLocal") : t("home.answersShortCloud"),
            })}
          </p>
          <div className={styles.facts}>
            <span className={styles.fact}>
              <AudioLines className={styles.icon} aria-hidden="true" />
              {t(AUDIO_SUMMARY_KEYS[draft.settings.audioMode])}
            </span>
            <span className={styles.fact}>
              <Monitor className={styles.icon} aria-hidden="true" />
              {effectiveDisplay?.label ?? t("home.primaryDisplay")}
            </span>
            <span className={styles.fact} data-exposed={captureVisible || undefined}>
              {captureVisible ? (
                <ShieldOff className={styles.icon} aria-hidden="true" />
              ) : (
                <ShieldCheck className={styles.icon} aria-hidden="true" />
              )}
              {t(captureVisible ? "home.visibleToCapture" : "home.hiddenFromCapture")}
            </span>
          </div>
          <p className={styles.footerNote}>{t("home.fromDefaults")}</p>
          {startBlockedKey === "home.startBlockedChecking" && (
            <p
              className={styles.footerNote}
              id="home-start-blocked"
              data-testid="home-start-blocked"
            >
              {t(startBlockedKey)}
            </p>
          )}
          {/* `useSession().start` swallows a failed `session:start` into
              `error` (session-context.tsx); without this the button would
              re-enable and say nothing. The text is whatever main reported. */}
          {error && <p className={styles.error}>{error}</p>}
          {refusal && <p className={styles.error}>{refusal}</p>}
          {/* The one primary action on the screen, and the only place on this
              page the brand fill appears. */}
          <Button
            type="button"
            variant="primary"
            className={styles.startButton}
            disabled={!canStart}
            aria-describedby={startBlockedKey !== null ? "home-start-blocked" : undefined}
            aria-keyshortcuts="Meta+Enter"
            onClick={() => void handleStart()}
          >
            <YuiFace className={styles.startFace} size={18} state="idle" />
            {starting ? t("home.starting") : isQuick ? t("home.quickCallStart") : t("home.start")}
            <kbd className={styles.startKeys} aria-hidden="true">
              ⌘⏎
            </kbd>
          </Button>
        </footer>
      </aside>
    </div>
  );
}

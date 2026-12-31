import { UpdateReadyBanner } from "@renderer/features/updates/update-ready-banner";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { type MessageKey, useLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  AudioLines,
  CircleHelp,
  Eye,
  FolderOpen,
  Ghost,
  History,
  Mic,
  Monitor,
  Plus,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import {
  isImplementedTranscriptionMode,
  type AudioMode,
  type CaptureDisplayOption,
  QUICK_CALL_NAME,
  QUICK_CALL_SLUG,
  type SessionKind,
  sessionAnswers,
  transcriptionOptionFor,
} from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useSettings } from "@renderer/app/settings-store";
import { useAudioInputs } from "@renderer/features/capture/use-audio-inputs";
import type { SettingsSection } from "@renderer/features/settings/settings-page";
import { VisibleStartDialog } from "@renderer/features/share-visibility/visible-start-dialog";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import {
  isByokVendor,
  KEYED_VENDORS,
  type KeyedProvider,
} from "@renderer/features/answering/keyed-vendors";
import { vendorNode } from "@renderer/features/answering/tree-lookup";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
import { resolveAnswerModel } from "@renderer/features/models/answer-model";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { useAccount } from "@renderer/features/account/use-account";
import { HomeFreeSessions } from "@renderer/features/free-sessions/home-free-sessions";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { usePermissionStatuses } from "@renderer/features/onboarding/use-permission-statuses";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { CONTINUE_REFUSAL_KEY } from "@renderer/features/session/continue-refusal";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { BringPanel, type BringSnapshot } from "./bring-panel";
import { CallAudioPromptSheet, shouldPromptForCallAudio } from "./call-audio-prompt";
import { checklistLines } from "./checklist-lines";
import { useContinueSuggestion } from "./continue-suggestion";
import styles from "./home.module.css";
import { lastUsedByProfile, orderByRecent } from "./profile-order";
import { ProfilePicker, QUICK_SELECTION } from "./profile-picker";
import { formatSessionDate } from "./session-meta";
import { useSessionDraft } from "./use-session-draft";

export interface HomePageProps {
  /**
   * "All settings", the call tiles, "Change in Settings" and "Add a key":
   * Settings, landing on the named section or row when one is given.
   */
  onOpenSettings: (section?: SettingsSection) => void;
  /** History, with that session already open when one is named. */
  onOpenHistory: (sessionId?: string) => void;
  /** "New", "Edit profile" and "Create your first profile": the Profiles page, with its create form already open when `create` is set. */
  onOpenProfiles: (options?: { create?: boolean }) => void;
  /** "Fix in setup", beside a Start that is not ready: the setup wizard, opened as a replay (Settings' "Run setup again"). */
  onOpenSetup: () => void;
}

const AUDIO_SUMMARY_KEYS = {
  microphone: "home.audioSummaryMicrophone",
  system: "home.audioSummarySystem",
  both: "home.audioSummaryBoth",
} as const satisfies Record<AudioMode, MessageKey>;

/** The same, naming the microphone the call starts on when the OS lists it ("MacBook Pro Microphone + call audio"). */
const AUDIO_TILE_KEYS = {
  microphone: "home.audioTileMicrophone",
  system: "home.audioSummarySystem",
  both: "home.audioTileBoth",
} as const satisfies Record<AudioMode, MessageKey>;

/** A tile's dot: ready, something to fix before or during the call, or the share-visible accent. */
type TileTone = "ok" | "warn" | "accent" | "checking";

/** A permission tile's tone from the OS status: unknown is "checking", not ready. */
function toneFor(status: string | undefined): TileTone {
  if (status === undefined) return "checking";
  return status === "granted" ? "ok" : "warn";
}

/**
 * One of the footer's "This call uses" tiles (Home v2 design): what the call
 * will run with, read from the stored defaults, and a button to the Settings
 * section that changes it. Amber when something there blocks the call or
 * its asks; the line under the tiles says what to fix.
 */
function CallTile({
  icon: Icon,
  label,
  value,
  tone,
  onClick,
  testId,
  share,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  tone: TileTone;
  onClick: () => void;
  testId: string;
  share?: "visible" | "hidden";
}) {
  return (
    <button
      type="button"
      className={styles.tile}
      data-tone={tone}
      data-share={share}
      data-testid={testId}
      onClick={onClick}
    >
      <span className={styles.tileHead}>
        <Icon className={styles.icon} aria-hidden="true" />
        <span className={styles.tileLabel}>{label}</span>
        <span className={styles.tileDot} aria-hidden="true" />
      </span>
      <span className={styles.tileValue}>{value}</span>
    </button>
  );
}

/** The greeting's time of day, by the local clock (Home v2 design: morning before 12, afternoon before 19). */
function greetingKey(hour: number): MessageKey {
  if (hour < 12) return "home.greetingMorning";
  if (hour < 19) return "home.greetingAfternoon";
  return "home.greetingEvening";
}

/** The name the greeting uses: the account's first name, or none while signed out or nameless. */
function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

/** The three ideas Home rests on, in the order a person meets them. */
const HOW_STEPS = [
  { icon: FolderOpen, title: "home.howProfileTitle", body: "home.howProfileBody" },
  { icon: AudioLines, title: "home.howCallTitle", body: "home.howCallBody" },
  { icon: History, title: "home.howHistoryTitle", body: "home.howHistoryBody" },
] as const satisfies readonly { icon: unknown; title: MessageKey; body: MessageKey }[];

/**
 * Home — "Who are you meeting?" (Claude Design "App 1 Home", 2026-10-16).
 *
 * One question and one button. The capture and engine choices that used to
 * fill this screen were never per-call overrides — since ADR-0018 they wrote
 * straight through to the stored defaults — so they now live only in
 * Settings, and the footer states what the call will run with and links
 * there. What stays on Home is what changes from one call to the next: the
 * profile, and what Yui will bring into the call (its checklist and notes).
 *
 * Nothing here mentions threads: a profile is reusable help, not a story
 * (ADR-0048), and the thread entity of
 * `docs/specs/2026-10-16-profiles-threads-and-session-launch.md` is not
 * built. The "Left open" column of the bring panel waits for it.
 */
export function HomePage({
  onOpenSettings,
  onOpenHistory: _onOpenHistory,
  onOpenProfiles,
  onOpenSetup,
}: HomePageProps) {
  const t = useTranslations();
  const answeringTree = useAnsweringTree();
  const locale = useLocale();
  const {
    profiles,
    loading: profilesLoading,
    createProfile,
    refresh: refreshProfiles,
  } = useProfiles();
  const { sessions } = useSessionHistory();
  const { start, continueCall, currentSession, error } = useSession();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  // Open while Home asks whether to start a call that is visible in screen share (ADR-0066).
  const [confirmingVisibleStart, setConfirmingVisibleStart] = useState(false);
  // The call the visible-start question is about when it came from Continue (ADR-0083), not Start.
  const [pendingContinue, setPendingContinue] = useState<string | null>(null);
  // The kind a start waiting on the visible-start dialog will run with.
  const [pendingKind, setPendingKind] = useState<SessionKind>("call");
  const [refusal, setRefusal] = useState<string | null>(null);
  const draft = useSessionDraft();

  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [bring, setBring] = useState<BringSnapshot | null>(null);
  const [starting, setStarting] = useState(false);
  // "How Yui fits together": open by default only for someone who has no
  // profile yet, because that is the person who has not met the idea.
  const [showHow, setShowHow] = useState<boolean | null>(null);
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
  const [hasKey, setHasKey] = useState<Partial<Record<KeyedProvider, boolean>>>({});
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
  // The microphone the call starts on is a stored default the draft does not
  // carry (`microphoneDeviceId`, chosen in the setup wizard): named when the
  // OS lists it, else the tile says only the mode.
  const { settings: storedSettings } = useSettings();
  const audioInputs = useAudioInputs();
  // The one-time call-audio sheet, for people who finished setup before the
  // wizard asked. Closed locally the moment it is answered.
  const [callAudioPromptClosed, setCallAudioPromptClosed] = useState(false);
  const callAudioPromptOpen = !callAudioPromptClosed && shouldPromptForCallAudio(storedSettings);
  const microphoneLabel =
    audioInputs.find((input) => input.deviceId === storedSettings.microphoneDeviceId)?.label ??
    null;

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
  const lastUsedText = useMemo(() => {
    const text = new Map<string, string>();
    for (const [slug, at] of lastUsed) {
      text.set(slug, t("home.lastUsed", { date: formatSessionDate(locale, at) }));
    }
    return text;
  }, [lastUsed, locale, t]);

  const selectedProfile = isQuick
    ? undefined
    : profiles.find((profile) => profile.slug === draft.profileSlug);
  const lastCallAt = selectedProfile ? lastUsed.get(selectedProfile.slug) : undefined;

  const primaryDisplay = displays.find((display) => display.isPrimary) ?? displays[0];
  const effectiveDisplayId = draft.settings.captureDisplayId ?? primaryDisplay?.id ?? "";
  const effectiveDisplay = displays.find((display) => display.id === effectiveDisplayId);

  // Where answers will really run for this call, and with which model, by the
  // rules main resolves an Ask with: only a confidential profile forces this
  // Mac (D13); a profile's `model:` picks the model inside that mode (ADR-0015
  // "Model precedence"). The footer names the model the Ask will request first.
  const answers = sessionAnswers(draft.settings);
  const answerModel = resolveAnswerModel({ answers, profile: selectedProfile });
  const answersLocal = answerModel.where === "local";
  // The chip names the profile as the reason only when the tree's effective
  // choice would otherwise leave this Mac: a stored coming-soon choice already
  // runs here on its own.
  const profileForcesLocal = answersLocal && answeringTree.effective.tier !== "LOCAL";
  const localModelId = answerModel.modelId;
  const answersSummary =
    answerModel.where === "local"
      ? t("home.answersTileLocal", { model: answerModel.modelId })
      : t("home.answersTileCloud", {
          provider: t(
            (vendorNode(answeringTree, answers.vendor)?.labelKey ??
              "answering.tierByokTitle") as MessageKey,
          ),
          model: answerModel.modelId,
        });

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
    const vendor = answers.vendor;
    if (!isByokVendor(vendor) || hasKey[KEYED_VENDORS[vendor].id] !== false) return null;
    if (vendor === "OPENAI") return { key: "home.answerNoOpenaiKey", section: "openaiKey" };
    if (vendor === "ANTHROPIC")
      return { key: "home.answerNoAnthropicKey", section: "anthropicKey" };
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

  const canStart =
    !profilesLoading && (isQuick || !!draft.profileSlug) && !starting && startBlockedKey === null;

  const handleStart = useCallback(
    async (kind: SessionKind = "call"): Promise<void> => {
      if (!canStart) return;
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
          // A call records no kind (absent = call); only solo is written (ADR-0088).
          ...(kind === "solo" ? { kind } : {}),
        });
      } finally {
        setStarting(false);
      }
    },
    [
      canStart,
      createProfile,
      draft.profileSlug,
      draft.settings,
      effectiveDisplayId,
      isQuick,
      start,
      t,
    ],
  );

  // "Continue <profile>?" (ADR-0083): the last call that ended within 2 h.
  const suggestion = useContinueSuggestion(sessions, currentSession !== null);
  const suggestionProfile = suggestion
    ? suggestion.call.profileSlug === QUICK_CALL_SLUG
      ? t("history.quickCall")
      : (profiles.find((profile) => profile.slug === suggestion.call.profileSlug)?.name ??
        suggestion.call.profileSlug)
    : null;

  const handleContinue = useCallback(
    async (sessionId: string): Promise<void> => {
      const call = sessions.find((session) => session.sessionId === sessionId);
      if (!call) return;
      // The picker follows the call being continued, so Home names its profile.
      if (call.profileSlug === QUICK_CALL_SLUG) setQuickPicked(true);
      else {
        setQuickPicked(false);
        setProfileSlug(call.profileSlug);
      }
      setRefusal(null);
      setStarting(true);
      try {
        const result = await continueCall(sessionId);
        if (result && !result.ok) setRefusal(t(CONTINUE_REFUSAL_KEY[result.reason]));
      } finally {
        setStarting(false);
      }
    },
    [sessions, setProfileSlug, continueCall, t],
  );

  const requestContinue = useCallback(
    (sessionId: string): void => {
      if (starting || confirmingVisibleStart) return;
      if (captureVisible && canHide) {
        setPendingContinue(sessionId);
        setConfirmingVisibleStart(true);
        return;
      }
      void handleContinue(sessionId);
    },
    [starting, confirmingVisibleStart, captureVisible, canHide, handleContinue],
  );

  // Every Start — the button, Quick call, ⌘⏎ — comes through here. While
  // "Visible in screen share" is on, the call would show in the user's share
  // from its first second, so Home asks first (ADR-0066); hidden, it starts at
  // once. A system that cannot hide at all is not asked: there is no mode to
  // turn off, and every surface already says visible.
  const requestStart = useCallback(
    (kind: SessionKind = "call"): void => {
      if (!canStart || confirmingVisibleStart) return;
      if (captureVisible && canHide) {
        setPendingKind(kind);
        setConfirmingVisibleStart(true);
        return;
      }
      void handleStart(kind);
    },
    [canStart, confirmingVisibleStart, captureVisible, canHide, handleStart],
  );

  // The visible-start question answers for a Continue as well as a Start.
  const proceed = useCallback(
    (): Promise<void> =>
      pendingContinue ? handleContinue(pendingContinue) : handleStart(pendingKind),
    [pendingContinue, pendingKind, handleContinue, handleStart],
  );

  const startVisible = useCallback((): void => {
    setConfirmingVisibleStart(false);
    setPendingContinue(null);
    setPendingKind("call");
    void proceed();
  }, [proceed]);

  const hideAndStart = useCallback(async (): Promise<void> => {
    setConfirmingVisibleStart(false);
    setPendingContinue(null);
    setPendingKind("call");
    await setCaptureVisible(false);
    await proceed();
  }, [proceed, setCaptureVisible]);

  const cancelVisibleStart = useCallback((): void => {
    setConfirmingVisibleStart(false);
    setPendingContinue(null);
    setPendingKind("call");
  }, []);

  // ⌘⏎ (Ctrl+Enter elsewhere) starts the call from anywhere on Home — the
  // chord printed on the button. Window-local, not a global shortcut.
  //
  // A layout effect, not a passive one: the listener must see the same
  // `canStart` the button shows in the same commit. A passive effect runs a
  // task later, so a chord pressed between the button turning enabled and that
  // task would hit the previous listener, whose `requestStart` still refused.
  // A person cannot type that fast; a test, and a loaded CI runner, can
  // (release-desktop run 40153856750, 2026-10-25).
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      // Never start a call behind the call-audio sheet: it asks first.
      if (callAudioPromptOpen) return;
      requestStart("call");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [requestStart, callAudioPromptOpen]);

  const howOpen = showHow ?? noProfiles;

  // "Good evening, Cristian." — the account's first name when signed in with
  // one (Home v2 design); the time of day alone otherwise. Read at render:
  // the page remounts often enough that a clock is not worth a timer.
  const account = useAccount();
  const greetingName =
    account?.state.status === "signed-in" ? firstName(account.state.user.name) : null;
  const greeting = t(greetingKey(new Date().getHours()));
  const greetingLine =
    greetingName === null
      ? t("home.greetingAlone", { greeting })
      : t("home.greeting", { greeting, name: greetingName });

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <p className={styles.greeting} data-testid="home-greeting">
            <YuiFace className={styles.greetingFace} size={22} state="idle" />
            {greetingLine}
          </p>
          <h1 className={styles.title}>
            {noProfiles ? t("home.titleFirst") : t("home.titleMany")}
          </h1>
          <p className={styles.description}>
            {noProfiles ? t("home.descriptionFirst") : t("home.descriptionMany")}
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => onOpenProfiles({ create: true })}>
          <Plus className={styles.icon} aria-hidden="true" />
          {t("home.new")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={styles.helpButton}
          aria-expanded={howOpen}
          aria-label={t("home.howTitle")}
          onClick={() => setShowHow(!howOpen)}
        >
          <CircleHelp className={styles.icon} aria-hidden="true" />
        </Button>
      </header>
      <HomeFreeSessions />
      <UpdateReadyBanner />

      {howOpen && (
        <ol className={styles.how} aria-label={t("home.howTitle")}>
          {HOW_STEPS.map((step, index) => (
            <li key={step.title} className={styles.howStep}>
              <div className={styles.howHead}>
                <span className={styles.howNumber}>{index + 1}</span>
                <span className={styles.howTitle}>{t(step.title)}</span>
                <step.icon className={styles.howIcon} aria-hidden="true" />
              </div>
              <p className={styles.howBody}>{t(step.body)}</p>
            </li>
          ))}
        </ol>
      )}

      <div className={styles.body}>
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

        {/* With no profile at all, the picker itself is the quick call's card
            and offers the first profile, so there is nothing to add here. */}
        {isQuick
          ? !noProfiles && (
              <div className={styles.quickNote}>
                <p>{t("home.quickCallNote")}</p>
              </div>
            )
          : bring && (
              <BringPanel
                snapshot={bring}
                lastCallText={lastCallAt ? formatSessionDate(locale, lastCallAt) : null}
                onEditProfile={() => onOpenProfiles()}
              />
            )}
      </div>

      <footer className={styles.footer}>
        {/* "This call uses": the four defaults the call runs with, each a
            door to its Settings section (Home v2 design). The tiles state
            what is; the lines under them say what to fix. */}
        <div className={styles.footerHead}>
          <span className={styles.footerEyebrow}>
            {t("home.thisCallUses")}
            <span className={styles.footerEyebrowNote}> · {t("home.yourDefaults")}</span>
          </span>
          <button type="button" className={styles.link} onClick={() => onOpenSettings()}>
            {t("home.allSettings")}
          </button>
        </div>
        <div className={styles.footerRow}>
          <div className={styles.tiles}>
            <CallTile
              icon={Mic}
              label={t("home.tileAudio")}
              value={
                <>
                  {microphoneLabel
                    ? t(AUDIO_TILE_KEYS[draft.settings.audioMode], { mic: microphoneLabel })
                    : t(AUDIO_SUMMARY_KEYS[draft.settings.audioMode])}
                  {" · "}
                  {/* Red only while audio will be kept ("saving"). */}
                  <span
                    className={styles.tileSaving}
                    data-saving={draft.settings.saveCallAudio === true}
                    data-testid="home-tile-audio-saving"
                  >
                    {draft.settings.saveCallAudio === true
                      ? t("home.audioSaving")
                      : t("home.audioNotSaving")}
                  </span>
                </>
              }
              tone={toneFor(permissions.statuses.microphone)}
              onClick={() => onOpenSettings("audio")}
              testId="home-tile-audio"
            />
            <CallTile
              icon={Monitor}
              label={t("home.tileScreen")}
              value={effectiveDisplay?.label ?? t("home.primaryDisplay")}
              tone={toneFor(permissions.statuses.screen)}
              onClick={() => onOpenSettings("audio")}
              testId="home-tile-screen"
            />
            <CallTile
              icon={Sparkles}
              label={t("home.tileAnswers")}
              value={answersSummary}
              tone={answerWarning ? "warn" : "ok"}
              onClick={() => onOpenSettings("answers")}
              testId="home-tile-answers"
            />
            {/* Whether the call will be visible in a screen share (ADR-0066),
                in the same words and colour as the share indicator. */}
            <CallTile
              icon={captureVisible ? Eye : Ghost}
              label={t("home.tileShare")}
              value={t(captureVisible ? "shareVisibility.visible" : "shareVisibility.hidden")}
              tone={captureVisible ? "accent" : "ok"}
              share={captureVisible ? "visible" : "hidden"}
              onClick={() => onOpenSettings("general")}
              testId="home-share-fact"
            />
          </div>
          {/* Beside Start, never instead of it: the last call, resumable for 2 h (ADR-0083). */}
          {suggestion && suggestionProfile !== null && (
            <Button
              type="button"
              variant="secondary"
              className={styles.continueButton}
              data-testid="home-continue"
              disabled={starting}
              onClick={() => requestContinue(suggestion.call.sessionId)}
            >
              <span className={styles.continueTitle}>
                {t("home.continueSuggestion", { profile: suggestionProfile })}
              </span>
              <span className={styles.continueMeta}>
                {t("home.continueEnded", { minutes: suggestion.minutesAgo })}
              </span>
            </Button>
          )}
          {/* The person alone, microphone only (ADR-0088). Same readiness gate and
              visible-in-share question as Start; ⌘⏎ stays on Start. */}
          <Button
            type="button"
            variant="outline"
            className={styles.soloButton}
            data-testid="home-start-solo"
            disabled={!canStart}
            onClick={() => requestStart("solo")}
          >
            <Mic size={16} aria-hidden="true" />
            {t("home.startSolo")}
          </Button>
          {/* The one primary action on the screen, and the only place on this
              page the brand fill appears. */}
          <Button
            type="button"
            variant="primary"
            className={styles.startButton}
            disabled={!canStart}
            aria-describedby={startBlockedKey !== null ? "home-start-blocked" : undefined}
            aria-keyshortcuts="Meta+Enter"
            onClick={() => requestStart("call")}
          >
            <YuiFace className={styles.startFace} size={18} state="idle" />
            {starting ? t("home.starting") : isQuick ? t("home.quickCallStart") : t("home.start")}
            <kbd className={styles.startKeys} aria-hidden="true">
              ⌘⏎
            </kbd>
          </Button>
        </div>
        <div className={styles.footerNotes}>
          {profileForcesLocal && (
            <span className={styles.overrideChip}>{t("home.profileAnswersLocal")}</span>
          )}
          {/* Answering on this Mac is honest about its cost. */}
          {answersLocal && (
            <p className={styles.footerNote} data-testid="home-local-slow-note">
              {t("languageModel.slowNote")}
            </p>
          )}
          {answerWarning && (
            <p className={styles.warning} data-testid="home-answer-warning">
              {t(answerWarning.key)}{" "}
              <button
                type="button"
                className={styles.link}
                onClick={() => onOpenSettings(answerWarning.section)}
              >
                {answerWarning.section ? t("home.answerAddKey") : t("home.changeInSettings")}
              </button>
            </p>
          )}
          {startBlockedKey !== null && (
            <p className={styles.warning} id="home-start-blocked" data-testid="home-start-blocked">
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
          {/* `useSession().start` swallows a failed `session:start` into
              `error` (session-context.tsx); without this the button would
              re-enable and say nothing. The text is whatever main reported. */}
          {error && <p className={styles.error}>{error}</p>}
          {refusal && <p className={styles.error}>{refusal}</p>}
        </div>
      </footer>
      {callAudioPromptOpen && (
        <CallAudioPromptSheet onClose={() => setCallAudioPromptClosed(true)} />
      )}
      {confirmingVisibleStart && (
        <VisibleStartDialog
          onStartVisible={startVisible}
          onHideAndStart={() => void hideAndStart()}
          onCancel={cancelVisibleStart}
        />
      )}
    </div>
  );
}

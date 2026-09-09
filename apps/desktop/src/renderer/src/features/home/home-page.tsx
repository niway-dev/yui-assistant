import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  isReasoningMode,
  type AudioMode,
  type CaptureDisplayOption,
  type TranscriptionMode,
  type ReasoningMode,
} from "@shared/types";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import styles from "./home.module.css";
import { useSessionDraft } from "./use-session-draft";

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Shown for a disabled option, folded into the button's own accessible name — one query proves both the label and the "not built yet" note. */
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
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.note && <span className={styles.note}>{option.note}</span>}
        </button>
      ))}
    </div>
  );
}

/** `""` stands for "no display resolved yet" — a native `<select>`'s value is always a string. */
const NO_DISPLAY_VALUE = "";

interface ProfileSummary {
  documents: number;
  items: number;
}

/**
 * Home — "Start a session." (spec "Home — Start a session."). One screen
 * that configures the call and one button that starts it, replacing the
 * old two-step "Start session" then "Start capture" flow.
 *
 * Every row the design calls for is drawn, including the ones this build
 * genuinely cannot run at all (Cloud transcription/reasoning, Gemini Live
 * streaming) — shown disabled with `home.notBuilt` rather than hidden, so
 * the product's whole shape stays visible. The local reasoning option is
 * different in kind, not degree: it is built (Phase 11), so it is drawn
 * disabled only when `llmModels.available()` reports no local model can
 * actually run right now, with a note that says that real reason
 * (`home.answerLocalModelUnavailable`) rather than the blanket
 * `home.notBuilt` — see the answer-model `<Select>` below. The capture rows
 * edit `useSessionDraft()`'s own copy of the defaults, never `useSettings()`
 * itself — see that hook's own doc comment for why.
 */
export function HomePage() {
  const t = useTranslations();
  const { profiles } = useProfiles();
  const { start, error } = useSession();
  const draft = useSessionDraft();

  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [starting, setStarting] = useState(false);
  // Whether *this build* can actually run local reasoning right now — the
  // same real state (`llmModels.available()`, Phase 11 Task 5) Settings'
  // language-model section reads, not a hardcoded disable. Starts `false`
  // (the honest default until the fetch resolves — a real build reports
  // `false` today regardless, since the shipped catalog carries no verified
  // entry yet, and there is no way to download one in this build either —
  // `IPC_CHANNELS.llmModelsList`'s own doc comment) and is re-fetched on
  // every mount, so returning to Home after a model becomes available
  // (Task 7) reflects it without an app restart.
  const [localReasoningAvailable, setLocalReasoningAvailable] = useState(false);

  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
  }, []);

  useEffect(() => {
    void window.api.llmModels.available().then(setLocalReasoningAvailable);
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
      setSummary({ documents: snapshot.notes.length, items });
    });
    return () => {
      cancelled = true;
    };
  }, [draft.profileSlug]);

  const primaryDisplay = displays.find((display) => display.isPrimary) ?? displays[0];
  const effectiveDisplayId =
    draft.settings.captureDisplayId ?? primaryDisplay?.id ?? NO_DISPLAY_VALUE;

  const handleStart = async (): Promise<void> => {
    if (!draft.profileSlug || starting) return;
    setStarting(true);
    try {
      await start(draft.profileSlug, {
        ...draft.settings,
        captureDisplayId: effectiveDisplayId || null,
      });
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <p className={styles.eyebrow}>{t("home.eyebrow")}</p>
        <h1 className={styles.title}>{t("home.title")}</h1>
        <p className={styles.description}>{t("home.description")}</p>
      </div>

      <Card>
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("home.runsOn")}</div>
            <p className={styles.hint}>{t("home.cloudHint")}</p>
          </div>
          <Segmented
            ariaLabel={t("home.runsOn")}
            value="thisMac"
            // No real setting backs this yet — Cloud is drawn disabled so the
            // product's future shape stays visible, and "This Mac" is the
            // only selectable (already-selected) option, so there is nothing
            // for a real handler to do today.
            onChange={() => {}}
            options={[
              { value: "thisMac", label: t("home.thisMac") },
              { value: "cloud", label: t("home.cloud"), disabled: true, note: t("home.notBuilt") },
            ]}
          />
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("home.profile")}</div>
            {summary && (
              <p className={styles.hint}>
                {t("home.profileSummary", { documents: summary.documents, items: summary.items })}
              </p>
            )}
          </div>
          <Select
            aria-label={t("home.profile")}
            value={draft.profileSlug}
            disabled={profiles.length === 0}
            onChange={(event) => draft.setProfileSlug(event.target.value)}
          >
            {profiles.map((profile) => (
              <option key={profile.slug} value={profile.slug}>
                {profile.name}
              </option>
            ))}
          </Select>
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("home.transcriptModel")}</div>
            <p className={styles.hint}>{t("home.transcriptModelHint")}</p>
          </div>
          <Select
            aria-label={t("home.transcriptModel")}
            value={draft.settings.transcriptionMode}
            // No setter for transcriptionMode exists yet (see useSessionDraft):
            // Gemini Live is drawn disabled, so Local Whisper is the only
            // selectable option and there is nothing for a real handler to do.
            onChange={() => {}}
          >
            <option value={"local-whisper" satisfies TranscriptionMode}>
              {t("home.transcriptLocalWhisper")}
            </option>
            <option value={"gemini-live" satisfies TranscriptionMode} disabled>
              {`${t("home.transcriptGeminiLive")} — ${t("home.notBuilt")}`}
            </option>
          </Select>
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("home.answerModel")}</div>
            <p className={styles.hint}>{t("home.answerModelHint")}</p>
          </div>
          <Select
            aria-label={t("home.answerModel")}
            value={draft.settings.reasoningMode}
            onChange={(event) => {
              const next = event.target.value;
              if (isReasoningMode(next)) draft.setReasoningMode(next);
            }}
          >
            <option value={"gemini" satisfies ReasoningMode}>{t("home.answerGemini")}</option>
            {/* Driven by the same real state Settings' language-model
              section reads (`llmModels.available()`, Phase 11 Task 5) — not
              a hardcoded disable. It starts selectable the moment a model is
              both verified and downloaded, with no code change here; until
              then it stays disabled, but for a true reason rather than "not
              built yet" — this option is built, there is just no model
              ready. */}
            <option
              value={"local-llama" satisfies ReasoningMode}
              disabled={!localReasoningAvailable}
            >
              {localReasoningAvailable
                ? t("home.answerLocalModel")
                : `${t("home.answerLocalModel")} — ${t("home.answerLocalModelUnavailable")}`}
            </option>
          </Select>
        </div>
      </Card>

      <Card>
        <div className={styles.cardHeader}>
          <h2 className={styles.label}>{t("home.captureTitle")}</h2>
          <Button type="button" variant="ghost" disabled>
            {t("home.changeDefaults")}
          </Button>
        </div>

        <div className={styles.row}>
          <div className={styles.label}>{t("home.audio")}</div>
          <Segmented<AudioMode>
            ariaLabel={t("home.audio")}
            value={draft.settings.audioMode}
            onChange={draft.setAudioMode}
            options={[
              { value: "microphone", label: t("settings.audioModeMicrophone") },
              { value: "system", label: t("settings.audioModeSystem") },
              { value: "both", label: t("settings.audioModeBoth") },
            ]}
          />
        </div>

        <div className={styles.row}>
          <div className={styles.label}>{t("home.screen")}</div>
          <Select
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
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("home.language")}</div>
            <p className={styles.hint}>{t("home.languageHint")}</p>
          </div>
          <Select aria-label={t("home.language")} value="auto" onChange={() => {}}>
            <option value="auto">{t("home.languageAuto")}</option>
          </Select>
        </div>
      </Card>

      <div className={styles.startRow}>
        <Button
          type="button"
          variant="primary"
          disabled={!draft.profileSlug || starting}
          onClick={() => void handleStart()}
        >
          {starting ? t("home.starting") : t("home.start")}
        </Button>
        {!draft.profileSlug && <p className={styles.needProfile}>{t("home.needProfile")}</p>}
        {/* `useSession().start` swallows a failed `session:start` into
            `error` (session-context.tsx) — without this the button would
            simply re-enable itself and say nothing, which is the worst
            possible answer on the app's primary action. No message key: the
            text is whatever main actually reported, never copy invented here. */}
        {error && <p className={styles.error}>{error}</p>}
      </div>
    </div>
  );
}

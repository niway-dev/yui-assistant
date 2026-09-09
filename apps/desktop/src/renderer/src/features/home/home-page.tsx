import { useEffect, useState } from "react";
import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import { AudioLines, Sparkles } from "lucide-react";
import type {
  AudioMode,
  CaptureDisplayOption,
  TranscriptionMode,
  ReasoningMode,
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

/**
 * Where this session runs. Cloud is drawn but not selectable yet, so the
 * value is a constant rather than state — the moment a setting backs it, this
 * becomes `draft.settings`' own field and nothing else on the screen moves.
 */
type RunsOn = "thisMac" | "cloud";
const RUNS_ON: RunsOn = "thisMac";

/** Each mode states its own consequence (doc §2.1); the screen shows the selected one's. */
const RUNS_ON_HINT_KEY: Record<RunsOn, MessageKey> = {
  thisMac: "home.thisMacHint",
  cloud: "home.cloudHint",
};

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
 * cannot run yet (Cloud transcription/reasoning, Gemini Live streaming) —
 * shown disabled with `home.notBuilt` rather than hidden, so the product's
 * whole shape stays visible. The capture rows edit `useSessionDraft()`'s own
 * copy of the defaults, never `useSettings()` itself — see that hook's own
 * doc comment for why.
 */
export function HomePage() {
  const t = useTranslations();
  const { profiles } = useProfiles();
  const { start, error } = useSession();
  const draft = useSessionDraft();

  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [starting, setStarting] = useState(false);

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

      {/* First, and outside a card: the mode governs what the lists below are
          allowed to contain, so it is a decision about the others rather than
          one more setting among them (doc §2.1). */}
      <div className={styles.runsOn}>
        <span className={styles.runsOnLabel}>{t("home.runsOn")}</span>
        <Segmented
          ariaLabel={t("home.runsOn")}
          value={RUNS_ON}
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
        {/* The consequence of the *selected* mode, not a fixed sentence: each
            mode has its own, and showing the other one's would describe a
            session the app is not about to run. */}
        <p className={styles.runsOnHint}>{t(RUNS_ON_HINT_KEY[RUNS_ON])}</p>
      </div>

      <Card>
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
      </Card>

      {/* Two cards, side by side (doc §2.3): a streaming transcript and a
          bursty answer are two different jobs with two different cost
          profiles. One "AI model" dropdown would hide that. */}
      <div className={styles.models}>
        <section className={styles.modelCard}>
          <div className={styles.modelHead}>
            <AudioLines className={styles.modelIcon} aria-hidden="true" />
            <h2 className={styles.modelTitle}>{t("home.transcriptModel")}</h2>
          </div>
          <p className={styles.modelHint}>{t("home.transcriptModelHint")}</p>
          <Select
            className={styles.modelSelect}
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
        </section>

        <section className={styles.modelCard}>
          <div className={styles.modelHead}>
            <Sparkles className={styles.modelIcon} aria-hidden="true" />
            <h2 className={styles.modelTitle}>{t("home.answerModel")}</h2>
          </div>
          <p className={styles.modelHint}>{t("home.answerModelHint")}</p>
          <Select
            className={styles.modelSelect}
            aria-label={t("home.answerModel")}
            value={draft.settings.reasoningMode}
            // No setter for reasoningMode exists yet (see useSessionDraft):
            // the local model is drawn disabled, so Gemini is the only
            // selectable option and there is nothing for a real handler to do.
            onChange={() => {}}
          >
            <option value={"gemini" satisfies ReasoningMode}>{t("home.answerGemini")}</option>
            <option value={"local-llama" satisfies ReasoningMode} disabled>
              {`${t("home.answerLocalModel")} — ${t("home.notBuilt")}`}
            </option>
          </Select>
        </section>
      </div>

      <Card>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardHeaderTitle}>{t("home.captureTitle")}</h2>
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
          className={styles.startButton}
          disabled={!draft.profileSlug || starting}
          onClick={() => void handleStart()}
        >
          {starting ? t("home.starting") : t("home.start")}
        </Button>
        {/* The consequence, stated next to the button rather than discovered
            after pressing it (doc §2.5). No key chord is drawn beside it:
            there is no global binding for Start, and a `<kbd>` for a shortcut
            that does not exist would be the interface lying. */}
        <p className={styles.startConsequence}>{t("home.startConsequence")}</p>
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

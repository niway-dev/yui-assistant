import { useLayoutEffect } from "react";
import { AudioLines, Clock, CloudOff, Folder, Info, type LucideIcon } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { CallAudioRetentionDays } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { Switch } from "./settings-primitives";
import styles from "./call-audio-consent-sheet.module.css";

const RETENTION_KEY = {
  30: "settings.consentRetention30",
  90: "settings.consentRetention90",
  forever: "settings.consentRetentionForever",
} as const;

/** Passed as a value: a literal `<call>` in a message would parse as a rich-text tag. */
export const CALL_AUDIO_PATH = "Application Support/Yui/sessions/<call>/audio";

/** "30 days", "90 days" or "until you delete it", for a sentence that names the retention. */
export function useRetentionLabel(retentionDays: CallAudioRetentionDays): string {
  const t = useTranslations();
  return t(RETENTION_KEY[retentionDays ?? "forever"]);
}

export interface CallAudioFactsProps {
  retentionDays: CallAudioRetentionDays;
  /** `full`: the setup wizard's stage, one fact per tile row. `compact`: a sheet, "Label · value" lines. */
  variant?: "full" | "compact";
}

/**
 * The one copy of what saving call audio means, shown on every surface that
 * asks for it (setup wizard, Home's one-time sheet, Settings' sheet): the four
 * facts always in the same order (what · where · how long · what never
 * happens), then the responsibility line. Each surface adds its own title,
 * switch and buttons around it.
 */
export function CallAudioFacts({ retentionDays, variant = "full" }: CallAudioFactsProps) {
  const t = useTranslations();
  const retention = useRetentionLabel(retentionDays);
  const facts: { icon: LucideIcon; label: string; value: string; mono?: boolean }[] = [
    {
      icon: AudioLines,
      label: t("settings.consentWhatLabel"),
      value: t("settings.consentWhatValue"),
    },
    {
      icon: Folder,
      label: t("settings.consentWhereLabel"),
      value: CALL_AUDIO_PATH,
      mono: true,
    },
    {
      icon: Clock,
      label: t("settings.consentHowLongLabel"),
      value:
        retentionDays === null
          ? t("settings.consentHowLongForever")
          : t("settings.consentHowLongTimed", { retention }),
    },
    {
      icon: CloudOff,
      label: t("settings.consentNeverLabel"),
      value: t("settings.consentLocal"),
    },
  ];
  return (
    <>
      <ul className={styles.facts} data-variant={variant} data-testid="call-audio-facts">
        {facts.map(({ icon: Icon, label, value, mono }) => (
          <li key={label} className={styles.fact}>
            <span className={styles.factIcon} aria-hidden="true">
              <Icon size={variant === "compact" ? 13 : 15} />
            </span>
            <span className={styles.factText}>
              <span className={styles.factLabel}>{label}</span>
              {variant === "compact" && (
                <span className={styles.factSep} aria-hidden="true">
                  {" · "}
                </span>
              )}
              <span className={styles.factValue} data-mono={mono || undefined}>
                {value}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className={styles.responsibility} data-variant={variant}>
        <Info size={variant === "compact" ? 13 : 14} aria-hidden="true" />
        <span>{t("settings.consentResponsibility")}</span>
      </p>
    </>
  );
}

export interface SaveCallAudioSwitchProps {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
}

/**
 * "Save call audio" with its switch. The label never changes; only the helper
 * line under it follows the state ("On: Yui keeps…" / "Off: Yui transcribes…").
 */
export function SaveCallAudioSwitch({ checked, onCheckedChange }: SaveCallAudioSwitchProps) {
  const t = useTranslations();
  return (
    <div className={styles.switchRow} data-testid="save-call-audio-switch-row">
      <div className={styles.switchText}>
        <div className={styles.switchTitle}>{t("settings.saveCallAudioTitle")}</div>
        <div className={styles.switchHelper} data-on={checked || undefined}>
          {checked ? t("settings.saveCallAudioOn") : t("settings.saveCallAudioOff")}
        </div>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        label={t("settings.saveCallAudioTitle")}
      />
    </div>
  );
}

export interface CallAudioConsentSheetProps {
  retentionDays: CallAudioRetentionDays;
  title: string;
  /** A small pill before the title (Home's "New"). */
  badge?: string;
  /** A quiet line beside the buttons (Home's "Shown once…"). */
  footnote?: string;
  /** The sheet's own switch (Home's sheet); absent where the switch that opened it lives outside (Settings). */
  saveSwitch?: SaveCallAudioSwitchProps;
  confirmLabel: string;
  declineLabel: string;
  onConfirm: () => void;
  onDecline: () => void;
  "data-testid"?: string;
}

/**
 * The call-audio sheet: the facts in front of the person before audio is
 * kept. Settings opens it the first time its switch goes on; Home opens it
 * once for people who finished setup before the setup wizard asked. In-DOM
 * (ADR-0073), never a native dialog. Escape and a click outside both mean the
 * decline button.
 */
export function CallAudioConsentSheet({
  retentionDays,
  title,
  badge,
  footnote,
  saveSwitch,
  confirmLabel,
  declineLabel,
  onConfirm,
  onDecline,
  "data-testid": testId = "call-audio-consent",
}: CallAudioConsentSheetProps) {
  const t = useTranslations();

  // A layout effect: the sheet opens after an async settings read, and Escape
  // must work from the same commit that draws it (same race as Home's ⌘⏎).
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDecline();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDecline]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onDecline}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-audio-consent-title"
        data-testid={testId}
        onClick={(event) => event.stopPropagation()}
      >
        <div>
          <div className={styles.titleLine}>
            {badge && <span className={styles.badge}>{badge}</span>}
            <h3 id="call-audio-consent-title" className={styles.title}>
              {title}
            </h3>
          </div>
          <p className={styles.intent}>{t("settings.consentIntent")}</p>
        </div>
        <CallAudioFacts retentionDays={retentionDays} variant="compact" />
        {saveSwitch && <SaveCallAudioSwitch {...saveSwitch} />}
        <div className={styles.actions}>
          {footnote && <span className={styles.footnote}>{footnote}</span>}
          <Button type="button" variant="secondary" onClick={onDecline}>
            {declineLabel}
          </Button>
          <Button type="button" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

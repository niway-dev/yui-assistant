import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AppSettings } from "@shared/types";
import { useSettings, type CallAudioPromptAnswer } from "@renderer/app/settings-store";
import { CallAudioConsentSheet } from "@renderer/features/settings/call-audio-consent-sheet";

/**
 * Whether Home puts the call-audio question to this person: someone who
 * finished (or put off) setup before the wizard asked it, and who has not
 * already consented in Settings. Answered once, by whichever surface came
 * first (`callAudioPromptSeen`).
 */
export function shouldPromptForCallAudio(
  settings: Pick<
    AppSettings,
    "hasCompletedOnboarding" | "callAudioPromptSeen" | "callAudioConsentAcknowledged"
  >,
): boolean {
  return (
    settings.hasCompletedOnboarding &&
    !settings.callAudioPromptSeen &&
    !settings.callAudioConsentAcknowledged
  );
}

/**
 * "New: save call audio" (App 7 Save Call Audio design, `home-sheet`): the
 * same facts as the wizard's stage, with the switch preselected on. "Turn on"
 * (or "Continue" once the switch is off) answers with the switch; "Not now",
 * Escape and a click outside answer "skip". It closes at once; the write
 * follows.
 */
export function CallAudioPromptSheet({ onClose }: { onClose: () => void }) {
  const t = useTranslations();
  const { settings, answerCallAudioPrompt } = useSettings();
  const [on, setOn] = useState(true);
  const answer = (choice: CallAudioPromptAnswer): void => {
    onClose();
    void answerCallAudioPrompt(choice);
  };
  return (
    <CallAudioConsentSheet
      data-testid="home-call-audio-sheet"
      retentionDays={settings.callAudioRetentionDays}
      badge={t("settings.consentNewBadge")}
      title={t("settings.consentNewTitle")}
      footnote={t("settings.consentShownOnce")}
      saveSwitch={{ checked: on, onCheckedChange: setOn }}
      confirmLabel={on ? t("settings.consentConfirm") : t("onboarding.continue")}
      declineLabel={t("settings.consentDecline")}
      onConfirm={() => answer(on ? "on" : "off")}
      onDecline={() => answer("skip")}
    />
  );
}

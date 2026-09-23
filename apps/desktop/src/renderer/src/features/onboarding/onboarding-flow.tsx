import { useEffect, useState } from "react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import type { PermissionKind, PermissionState } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { YuiFace } from "@renderer/ui/yui-face";
import { PERMISSION_STATUS_LABEL_KEY } from "./permission-status-label";
import styles from "./onboarding-flow.module.css";

const PERMISSION_STEPS: readonly PermissionKind[] = ["microphone", "screen"];
type Step = "welcome" | PermissionKind | "done";
const STEP_ORDER: readonly Step[] = ["welcome", ...PERMISSION_STEPS, "done"];

const TITLE_KEY: Record<PermissionKind, MessageKey> = {
  microphone: "onboarding.micTitle",
  screen: "onboarding.screenTitle",
};
const DESCRIPTION_KEY: Record<PermissionKind, MessageKey> = {
  microphone: "onboarding.micDescription",
  screen: "onboarding.screenDescription",
};

function isPermissionStep(step: Step): step is PermissionKind {
  return step === "microphone" || step === "screen";
}

export interface OnboardingFlowProps {
  /** Called once the user reaches, or explicitly dismisses past, the last step. */
  onFinish: () => void;
}

/**
 * First-run onboarding (`docs/execution-plan.md` Phase 4): a real, explicit
 * step per permission kind — microphone, then screen-recording-for-audio —
 * each showing the *real* status the main process returns, never an
 * assumption ("shows the real status afterwards" is the spec's own wording,
 * `09-reimplementation-reference.md` §2/Onboarding). Re-enterable from
 * Settings by mounting this same component again with a fresh `onFinish`
 * (see `settings-page.tsx`) — nothing here depends on whether this is the
 * very first run or a replay.
 */
export function OnboardingFlow({ onFinish }: OnboardingFlowProps) {
  const t = useTranslations();
  const [stepIndex, setStepIndex] = useState(0);
  const [statuses, setStatuses] = useState<Partial<Record<PermissionKind, PermissionState>>>({});
  const [isRequesting, setIsRequesting] = useState(false);

  const step = STEP_ORDER[stepIndex] ?? "welcome";

  // Seed the real current status the moment a permission step is entered —
  // never invent "granted"/"denied" from the preference or from silence.
  useEffect(() => {
    if (!isPermissionStep(step) || statuses[step] !== undefined) return;
    let cancelled = false;
    void window.api.permissions.check().then((status) => {
      if (!cancelled) setStatuses((prev) => ({ ...prev, [step]: status[step] }));
    });
    return () => {
      cancelled = true;
    };
  }, [step, statuses]);

  // "Open System Settings" sends the grant itself outside this window
  // entirely — there is no click inside the app to hang a re-check off of.
  // Re-checking the current step on refocus is the same "the user just came
  // back" signal `use-capture.ts` relies on for the same reason
  // (`docs/progress.md`'s Phase 4 entry: macOS/Electron expose no native
  // "permission changed" event).
  useEffect(() => {
    const refreshCurrentStep = (): void => {
      if (!isPermissionStep(step)) return;
      void window.api.permissions.check().then((status) => {
        setStatuses((prev) => ({ ...prev, [step]: status[step] }));
      });
    };
    window.addEventListener("focus", refreshCurrentStep);
    return () => window.removeEventListener("focus", refreshCurrentStep);
  }, [step]);

  const goNext = (): void => {
    if (stepIndex >= STEP_ORDER.length - 1) {
      onFinish();
      return;
    }
    setStepIndex(stepIndex + 1);
  };

  const requestPermission = async (kind: PermissionKind): Promise<void> => {
    setIsRequesting(true);
    const status = await window.api.permissions.request(kind);
    setStatuses((prev) => ({ ...prev, [kind]: status[kind] }));
    setIsRequesting(false);
  };

  const title = isPermissionStep(step) ? (
    t(TITLE_KEY[step])
  ) : step === "welcome" ? (
    // Yui greets the person on the very first screen they see — the
    // friendliest of the three brand spots, so the biggest, "ready" face.
    <span className={styles.welcomeTitle}>
      <YuiFace size={56} state="ready" />
      <span>{t("onboarding.welcomeTitle")}</span>
    </span>
  ) : (
    t("onboarding.doneTitle")
  );
  const description = isPermissionStep(step)
    ? t(DESCRIPTION_KEY[step])
    : step === "welcome"
      ? t("onboarding.welcomeDescription")
      : t("onboarding.doneDescription");

  const currentStatus = isPermissionStep(step) ? statuses[step] : undefined;

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t("onboarding.title")}
    >
      <Card title={title} description={description}>
        {isPermissionStep(step) && (
          <div className={styles.permissionStep}>
            <p className={styles.status} data-status={currentStatus ?? "checking"}>
              {currentStatus
                ? t(PERMISSION_STATUS_LABEL_KEY[currentStatus])
                : t("onboarding.checkingStatus")}
            </p>
            <div className={styles.actions}>
              {/* Nothing left to grant once the OS says granted — `request`
                  would return immediately anyway; a button that does nothing
                  reads as "something is still missing". */}
              {currentStatus !== "granted" && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={isRequesting}
                  onClick={() => void requestPermission(step)}
                >
                  {t("onboarding.grant")}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={() => void window.api.permissions.openSystemSettings(step)}
              >
                {t("onboarding.openSettings")}
              </Button>
            </div>
          </div>
        )}

        <div className={styles.footer}>
          <Button type="button" variant="ghost" onClick={onFinish}>
            {t("onboarding.skip")}
          </Button>
          <Button type="button" variant="secondary" onClick={goNext}>
            {stepIndex >= STEP_ORDER.length - 1 ? t("onboarding.finish") : t("onboarding.next")}
          </Button>
        </div>
      </Card>
    </div>
  );
}

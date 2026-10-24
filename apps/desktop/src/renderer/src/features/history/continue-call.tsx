import { useState, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  callAudioMs,
  continueRefusal,
  type ProfileSummaryDto,
  type SessionSummary,
} from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useSettings } from "@renderer/app/settings-store";
import { draftSessionSettings } from "@renderer/features/home/use-session-draft";
import { useCallAudioManifest } from "@renderer/features/replay/use-call-replay";
import { CONTINUE_REFUSAL_KEY } from "@renderer/features/session/continue-refusal";
import { useSession } from "@renderer/features/session/session-context";
import { VisibleStartDialog } from "@renderer/features/share-visibility/visible-start-dialog";
import { Button } from "@renderer/ui/button";
import styles from "./history.module.css";

/**
 * The call page's way back into a call (ADR-0083): "Continue call" while the
 * call ended under 24 h ago and every limit allows another part; past that,
 * "New call with this profile", a fresh call on the same profile (the earlier
 * call's summary already reaches it through the profile's `history.md`). A
 * refused continue says why, in the page. Both go through the
 * visible-in-share question a Start asks (ADR-0066). Nothing while the call
 * is still running.
 */
export function useContinueCall(
  call: SessionSummary,
  profiles: readonly ProfileSummaryDto[],
): { actions: ReactNode; notice: ReactNode; dialog: ReactNode } {
  const t = useTranslations();
  const { continueCall } = useSession();
  const { settings } = useSettings();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  const { manifest } = useCallAudioManifest(call.sessionId);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"continue" | "new" | null>(null);

  if (call.endedAt === null) return { actions: null, notice: null, dialog: null };
  // Unknown audio (still loading) is not a reason to hide the button: main checks again.
  const allowed = continueRefusal(call, Date.now(), callAudioMs(manifest ?? null)) === null;

  const run = async (kind: "continue" | "new"): Promise<void> => {
    setRefusal(null);
    setBusy(true);
    try {
      if (kind === "continue") {
        const result = await continueCall(call.sessionId);
        if (result && !result.ok) setRefusal(t(CONTINUE_REFUSAL_KEY[result.reason]));
      } else {
        const audioSaving = profiles.find(
          (profile) => profile.slug === call.profileSlug,
        )?.audioSaving;
        // Called directly so a refused start is said here, not lost in the context's error.
        await window.api.session.start(
          call.profileSlug,
          draftSessionSettings(settings, audioSaving),
        );
      }
    } catch (failure) {
      setRefusal(
        t("history.actionFailed", {
          message: failure instanceof Error ? failure.message : String(failure),
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const request = (kind: "continue" | "new"): void => {
    if (busy) return;
    if (captureVisible && canHide) {
      setConfirming(kind);
      return;
    }
    void run(kind);
  };

  const kind = allowed ? "continue" : "new";
  return {
    actions: (
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        data-testid={allowed ? "call-continue" : "call-new-with-profile"}
        onClick={() => request(kind)}
      >
        {allowed ? t("history.continueCall") : t("history.newCallWithProfile")}
      </Button>
    ),
    notice: refusal && (
      <p className={styles.digestError} role="alert">
        {refusal}
      </p>
    ),
    dialog: confirming && (
      <VisibleStartDialog
        onStartVisible={() => {
          setConfirming(null);
          void run(confirming);
        }}
        onHideAndStart={() => {
          setConfirming(null);
          void setCaptureVisible(false).then(() => run(confirming));
        }}
        onCancel={() => setConfirming(null)}
      />
    ),
  };
}

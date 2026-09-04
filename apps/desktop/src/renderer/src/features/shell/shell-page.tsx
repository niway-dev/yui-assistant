import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { CapturePanel } from "@renderer/features/capture/capture-panel";
import { Card } from "@renderer/ui/card";
import styles from "./shell.module.css";

/**
 * The Overlay tab. Phase 1's own placeholder proved the process boundary;
 * this phase (`docs/execution-plan.md` Phase 4) adds the "prove it's live"
 * surface directly here — there is no session concept yet (Phases 6-9), so
 * `<CapturePanel />` is this phase's minimal, deliberate home for the two
 * meters, not a preview of the eventual live-session view. See
 * `docs/progress.md`'s Phase 4 entry for the full scoping note.
 */
export function ShellPage() {
  const t = useTranslations();
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    void window.api.app.getVersion().then(setVersion);
  }, []);

  return (
    <>
      <Card title={t("shell.title")} description={t("shell.description")}>
        <p className={styles.version}>{t("shell.version", { version: version ?? "…" })}</p>
      </Card>
      <CapturePanel />
    </>
  );
}

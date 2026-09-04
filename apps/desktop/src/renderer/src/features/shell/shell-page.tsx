import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Card } from "@renderer/ui/card";
import styles from "./shell.module.css";

/**
 * Phase 1's whole product surface: proof that the shell boots, not the
 * product. The protected overlay, capture, live thread and reasoning views
 * are Phases 2 through 7 (docs/execution-plan.md).
 *
 * Reading the app version through `window.api.app.getVersion()` doubles as a
 * visible, manually-checkable instance of the typed IPC round trip — a real
 * `invoke` crossing the preload bridge, not just a settings echo.
 */
export function ShellPage() {
  const t = useTranslations();
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    void window.api.app.getVersion().then(setVersion);
  }, []);

  return (
    <Card title={t("shell.title")} description={t("shell.description")}>
      <p className={styles.version}>{t("shell.version", { version: version ?? "…" })}</p>
    </Card>
  );
}

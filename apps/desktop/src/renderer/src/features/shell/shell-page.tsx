import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { CapturePanel } from "@renderer/features/capture/capture-panel";
import { LiveThreadPanel } from "@renderer/features/thread/live-thread-panel";
import { Card } from "@renderer/ui/card";
import styles from "./shell.module.css";

/**
 * The Overlay tab. Phase 1's own placeholder proved the process boundary;
 * Phase 4 added the "prove it's live" capture surface; this phase
 * (`docs/execution-plan.md` Phase 7) adds the live session thread — the
 * actual point of the overlay.
 *
 * Layout decision: the thread sits above the capture panel, in the same
 * document flow `app.module.css`'s `.content` already lays every tab's
 * cards out in (a flex column with a shared `gap`, inside `.main`'s own
 * page-level scroll) — unchanged for Profiles/Settings. The thread gets its
 * own *independent* scroll region (`thread-view.module.css`'s `.thread`:
 * `max-height` + `overflow-y: auto`, deliberately a fixed max-height rather
 * than `flex: 1`, so it scrolls internally regardless of `.content`'s own
 * unbounded height) — that, not the shared page scroll, is what "the thread
 * stays readable through a long meeting" and the scroll-by-shortcut actions
 * actually operate on; the capture panel stays exactly as Phase 4 built it,
 * below, unaffected. Considered collapsing the capture panel into a compact
 * status strip once the thread has content, per the task's own suggested
 * alternative — not done: there is no session-start/stop lifecycle yet to
 * key that collapse off (Phase 8/9), and the two meters are still the only
 * "is this actually capturing" signal this build has, so keeping them
 * unconditionally visible reads as more honest than a heuristic (e.g.
 * "rows.length > 0") that would flip based on unrelated live-thread state.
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
      <LiveThreadPanel />
      <CapturePanel />
    </>
  );
}

import { Eye, Ghost } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import styles from "./share-visibility-indicator.module.css";

/**
 * How much room the surface has for the indicator:
 *
 * - `bar` — the right end of the base app's top bar, with the full label (the
 *   Home v2 design's top-bar share chip).
 * - `corner` — the welcome and setup screens, which have no top bar: the same
 *   chip, absolutely placed in the title-bar strip beside the traffic lights.
 * - `cornerCompact` — `corner` with the one-word label, for the setup wizard,
 *   whose 15rem stage rail leaves the full label too little room beside the
 *   traffic lights.
 * - `pill` — a chip in a crowded header (the expanded rail, the panel), with
 *   a one-word label.
 * - `slim` — the 60px collapsed rail: an icon over a one-word label.
 * - `line` — a status line with no fill, for the rail's menu popover.
 */
export type ShareVisibilityVariant = "bar" | "corner" | "cornerCompact" | "pill" | "slim" | "line";

/**
 * The always-present answer to "can the people I'm sharing my screen with see
 * Yui?" (`docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`).
 *
 * Both states always render — never only the exposed one — so the absence of
 * a warning is never what tells the user they are hidden. Hidden is calm (a
 * quiet chip, a ghost); visible is the brand fill with an eye. The state comes
 * only from `useCaptureVisibility`, which only ever holds what main reported.
 *
 * Status only, by the owner's decision: the mode changes in Settings alone,
 * so no indicator is a control. Its description says where to change it.
 */
export function ShareVisibilityIndicator({ variant }: { variant: ShareVisibilityVariant }) {
  const t = useTranslations();
  const { captureVisible, canHide } = useCaptureVisibility();
  const share = captureVisible ? "visible" : "hidden";
  const Icon = captureVisible ? Eye : Ghost;
  const label = t(captureVisible ? "shareVisibility.visible" : "shareVisibility.hidden");
  const shortLabel = t(
    captureVisible ? "shareVisibility.visibleShort" : "shareVisibility.hiddenShort",
  );
  const detail = !canHide
    ? t("shareVisibility.cannotHideDetail")
    : `${t(captureVisible ? "shareVisibility.visibleDetail" : "shareVisibility.hiddenDetail")} ${t("shareVisibility.changeInSettings")}`;
  const full = variant === "bar" || variant === "corner" || variant === "line";
  const text = full ? label : shortLabel;
  const className = [
    variant === "slim" ? styles.slim : styles.chip,
    variant === "line" ? styles.line : "",
    variant === "corner" || variant === "cornerCompact" ? styles.corner : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className={className}
      data-share={share}
      data-testid="share-visibility"
      role="status"
      aria-label={full ? undefined : label}
      aria-description={`${label}. ${detail}`}
    >
      <Icon size={variant === "slim" ? 14 : 12} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

/**
 * The live-session design's "Visible mode" strip, across the top of the
 * expanded rail and the panel, only while visible: the eye tile, the mode's
 * name and what it exposes. No "Hide" button — the mode changes in Settings.
 * While it shows, it is the surface's share indicator: the header chip steps
 * aside, as in the design, so the top never says "Visible" twice.
 */
export function ShareVisibleStrip({ surface }: { surface: "rail" | "panel" }) {
  const t = useTranslations();
  const { captureVisible } = useCaptureVisibility();
  if (!captureVisible) return null;
  return (
    <div
      className={styles.strip}
      data-surface={surface}
      data-testid="share-visible-strip"
      role="status"
    >
      <span className={styles.stripTile} aria-hidden="true">
        <Eye size={14} />
      </span>
      <div className={styles.stripText}>
        <div className={styles.stripTitle}>{t("shareVisibility.visible")}</div>
        <div className={styles.stripDetail}>
          {t(surface === "rail" ? "shareVisibility.stripRail" : "shareVisibility.stripPanel")}
        </div>
      </div>
    </div>
  );
}

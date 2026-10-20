import { Eye, Ghost } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import styles from "./share-visibility-indicator.module.css";

/**
 * How much room the surface has for the indicator:
 *
 * - `bar` — the main window's status bar: the state, what it means, and the
 *   one action that flips it.
 * - `pill` — a chip in a crowded header (the expanded rail, the panel). The
 *   chip itself is the toggle.
 * - `slim` — the 60px collapsed rail: an icon over a one-word label, also a
 *   toggle.
 * - `line` — a status line with no control, for the rail's menu popover,
 *   where a click would close the menu it belongs to.
 */
export type ShareVisibilityVariant = "bar" | "pill" | "slim" | "line";

/**
 * The always-present answer to "can the people I'm sharing my screen with see
 * Yui?" (`docs/adr/0063-visible-in-screen-share-is-a-product-mode.md`).
 *
 * Both states always render — never only the exposed one — so the absence of
 * a warning is never what tells the user they are hidden. Hidden is calm (a
 * quiet chip, a ghost); visible is the brand fill with an eye. The state comes
 * only from `useCaptureVisibility`, which only ever holds what main reported.
 *
 * When this build or platform cannot hide at all, it says visible and offers
 * no toggle: a switch that cannot do anything would suggest it could.
 */
export function ShareVisibilityIndicator({ variant }: { variant: ShareVisibilityVariant }) {
  const t = useTranslations();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  const share = captureVisible ? "visible" : "hidden";
  const Icon = captureVisible ? Eye : Ghost;
  const label = t(captureVisible ? "shareVisibility.visible" : "shareVisibility.hidden");
  const shortLabel = t(
    captureVisible ? "shareVisibility.visibleShort" : "shareVisibility.hiddenShort",
  );
  const detail = !canHide
    ? t("shareVisibility.cannotHideDetail")
    : t(captureVisible ? "shareVisibility.visibleDetail" : "shareVisibility.hiddenDetail");
  const actionHint = t(
    captureVisible ? "shareVisibility.makeHiddenHint" : "shareVisibility.makeVisibleHint",
  );
  const toggle = (): void => void setCaptureVisible(!captureVisible);
  const interactive = canHide && variant !== "line";

  if (variant === "bar") {
    return (
      <div
        className={styles.bar}
        data-share={share}
        data-testid="share-visibility"
        role="status"
        aria-live="polite"
      >
        <span className={styles.chip} data-share={share}>
          <Icon size={13} aria-hidden="true" />
          {label}
        </span>
        <span className={styles.detail}>{detail}</span>
        {canHide && (
          <button
            type="button"
            className={styles.action}
            data-share={share}
            aria-pressed={captureVisible}
            aria-label={actionHint}
            data-testid="share-visibility-toggle"
            onClick={toggle}
          >
            {t(captureVisible ? "shareVisibility.makeHidden" : "shareVisibility.makeVisible")}
          </button>
        )}
      </div>
    );
  }

  const className = variant === "slim" ? styles.slim : styles.chip;
  const text = variant === "line" ? label : shortLabel;
  const content = (
    <>
      <Icon size={variant === "slim" ? 14 : 12} aria-hidden="true" />
      <span>{text}</span>
    </>
  );

  if (!interactive) {
    return (
      <span
        className={`${className} ${variant === "line" ? styles.line : ""}`}
        data-share={share}
        data-testid="share-visibility"
        role="status"
        title={`${label}. ${detail}`}
      >
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`${className} ${styles.toggle}`}
      data-share={share}
      data-testid="share-visibility"
      aria-pressed={captureVisible}
      aria-label={`${label}. ${actionHint}`}
      title={`${label}. ${detail} ${actionHint}.`}
      onClick={toggle}
    >
      {content}
    </button>
  );
}

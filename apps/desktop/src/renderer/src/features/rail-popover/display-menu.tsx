import { useTranslations } from "@invisible-assistant/i18n";
import { Check, Info } from "lucide-react";
import { resolutionClass } from "@shared/rail-popover";
import type { RailPopoverDisplayState } from "@shared/types";
import { Listbox } from "@renderer/ui/listbox";
import { thumbSize } from "./thumb-size";
import styles from "./rail-popover.module.css";

/**
 * The display menu: where Capture takes its screenshots from. Each row is a
 * thumbnail at the display's real aspect ratio, its name, and what is known
 * about it — resolution class, "built-in", and "Yui is here" for the display the
 * rail sits on (marked on the thumbnail with a stripe on the rail's side).
 * Choosing one changes what Capture sees and nothing else: it never moves the
 * rail.
 */
export function DisplayMenu({ state }: { state: RailPopoverDisplayState }) {
  const t = useTranslations();
  const host = state.displays.find((display) => display.hostsRail);

  return (
    <>
      <div className={styles.header}>
        <span className={styles.headerTitle}>{t("railPopover.displayHeader")}</span>
        <span className={styles.headerSubtitle}>
          {t("railPopover.displayCount", { count: state.displays.length })}
        </span>
      </div>
      <Listbox label={t("railPopover.displayHeader")}>
        {state.displays.map((display) => {
          const selected = display.id === state.selectedId;
          const thumb = thumbSize(display.width, display.height);
          const meta = [
            resolutionClass(display.width, display.height, display.scaleFactor),
            display.internal ? t("railPopover.displayBuiltIn") : null,
            display.hostsRail ? t("railPopover.displayYuiIsHere") : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <div
              key={display.id}
              role="option"
              aria-selected={selected}
              tabIndex={-1}
              className={styles.option}
              data-kind="display"
              data-selected={selected || undefined}
              onClick={() =>
                void window.api.railPopover.select({ menu: "display", id: display.id })
              }
            >
              <span className={styles.thumbCell}>
                <span
                  className={styles.thumb}
                  data-selected={selected || undefined}
                  style={{ width: `${thumb.width}px`, height: `${thumb.height}px` }}
                >
                  {display.hostsRail && (
                    <span className={styles.thumbRail} data-side={state.side} aria-hidden="true" />
                  )}
                </span>
              </span>
              <span className={styles.optionText}>
                <span className={styles.optionName}>{display.name}</span>
                <span className={styles.optionMeta}>{meta}</span>
              </span>
              {selected && (
                <Check
                  size={15}
                  className={styles.check}
                  aria-label={t("railPopover.displaySelected")}
                />
              )}
            </div>
          );
        })}
      </Listbox>
      <div className={styles.divider} />
      <div className={styles.note}>
        <Info size={13} className={styles.noteIcon} aria-hidden="true" />
        <span>
          {t("railPopover.displayInfo", { name: host?.name ?? t("widget.primaryDisplay") })}
        </span>
      </div>
    </>
  );
}

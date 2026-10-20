import { useEffect, useRef } from "react";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { ShareVisibilityIndicator } from "@renderer/features/share-visibility/share-visibility-indicator";
import { useContentHeight } from "@renderer/features/widget/use-content-height";
import { DisplayMenu } from "./display-menu";
import { MicMenu } from "./mic-menu";
import { useRailPopoverState } from "./use-rail-popover-state";
import styles from "./rail-popover.module.css";

/**
 * What the selector popover's window renders: one menu at a time, drawn from
 * the state main hands it, and nothing more. It owns no data and no open state
 * — the rail's renderer owns the data (the capture engine lives there) and main
 * owns the window — it only reports how tall it is, so main can size and show
 * the window, and tells main what was chosen or that Esc was pressed.
 */
export function RailPopover() {
  const state = useRailPopoverState();
  const { captureVisible } = useCaptureVisibility();
  const stateRef = useRef(state);
  stateRef.current = state;

  // Esc closes from anywhere in the window, not only from inside the list.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || !stateRef.current) return;
      event.preventDefault();
      void window.api.railPopover.close("escape");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const measure = useContentHeight(true, (height) => {
    // A closed popover renders nothing; its empty height is not a measurement.
    if (stateRef.current) void window.api.railPopover.reportHeight(height);
  });

  return (
    <section className={styles.surface}>
      <div
        ref={measure}
        className={styles.popover}
        data-testid="rail-popover"
        data-menu={state?.menu}
        data-share={captureVisible ? "visible" : "hidden"}
      >
        {state?.menu === "mic" && <MicMenu key="mic" content={state} />}
        {state?.menu === "display" && <DisplayMenu key="display" state={state} />}
        {/* A menu window is in the share too (ADR-0066), so it says so — as a
            plain line, not a control: a click here would close the menu. */}
        {state && (
          <div className={styles.shareFooter}>
            <ShareVisibilityIndicator variant="line" />
          </div>
        )}
      </div>
    </section>
  );
}

import { useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, Mic, Monitor } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { usePlatform } from "@renderer/app/platform-context";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { LevelBars } from "@renderer/features/capture/level-bars";
import { useAudioInputs } from "@renderer/features/capture/use-audio-inputs";
import { useCapture } from "@renderer/features/capture/use-capture";
import { useCaptureSnapshot } from "@renderer/features/capture/use-capture-snapshot";
import { useDisplays } from "@renderer/features/capture/use-displays";
import { useSession } from "@renderer/features/session/session-context";
import { resolutionClass } from "@shared/rail-popover";
import type {
  CaptureDisplayOption,
  RailPopoverContent,
  RailPopoverMenu,
  RailPopoverMicContent,
} from "@shared/types";
import styles from "./widget.module.css";

/** The level is sent to the popover in 1/16 steps: the bars are 14px tall, so finer changes cost an IPC message and show nothing. */
const LEVEL_STEPS = 16;

function quantise(level: number): number {
  return Math.round(Math.min(1, Math.max(0, level)) * LEVEL_STEPS) / LEVEL_STEPS;
}

/**
 * One of the two 48px trigger rows: an icon tile, a caption over the value,
 * whatever the row adds (the live level, the resolution chip) and a chevron
 * that turns while the menu is open.
 *
 * It is a button, not a native `<select>`: the menu is a window of its own
 * (`RailPopover`) because this window is 280px wide and cannot draw outside
 * itself. `aria-haspopup="listbox"` and `aria-expanded` say so.
 */
function TriggerRow({
  testId,
  tone,
  icon: Icon,
  caption,
  value,
  open,
  disabled,
  triggerRef,
  onToggle,
  onOpenKey,
  children,
}: {
  testId: string;
  tone: "me" | "screen";
  icon: typeof Mic;
  caption: string;
  value: string;
  open: boolean;
  disabled: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onToggle(): void;
  onOpenKey(): void;
  children?: ReactNode;
}) {
  return (
    <button
      ref={triggerRef}
      type="button"
      className={[styles.noDrag, styles.trigger].join(" ")}
      data-testid={testId}
      data-open={open || undefined}
      aria-haspopup="listbox"
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!open) onOpenKey();
        }
      }}
    >
      <span className={styles.triggerTile} data-tone={tone}>
        <Icon size={14} aria-hidden="true" />
      </span>
      <span className={styles.triggerText}>
        <span className={styles.triggerCaption}>{caption}</span>
        <span className={styles.triggerValue}>{value}</span>
      </span>
      {children}
      {!disabled && <ChevronDown size={14} className={styles.triggerChevron} aria-hidden="true" />}
    </button>
  );
}

/** Where the display the capture is pointed at is, by the id the engine or the session holds. */
function pickDisplay(
  displays: readonly CaptureDisplayOption[],
  id: string | null,
): CaptureDisplayOption | null {
  return id === null ? null : (displays.find((display) => display.id === id) ?? null);
}

/**
 * The rail's two selector rows — the microphone and the display Capture reads
 * — and the popover window each one opens.
 *
 * This component owns the data (the capture engine lives in this window) and
 * the open state; it never positions anything. Opening sends main the trigger
 * row's rectangle, relative to this window, plus the menu's content; main puts
 * the popover beside it. While it stays open, content that changes (the live
 * level, a device plugged in) is sent again. A row chosen in the popover comes
 * back here and does exactly what the old `<select>`'s `onChange` did.
 */
export function RailSelectors() {
  const t = useTranslations();
  const platform = usePlatform();
  const { currentSession } = useSession();
  const { isRunning, captureState, micLevel, micMuted } = useCapture();
  const snapshot = useCaptureSnapshot();
  const inputs = useAudioInputs();
  const displays = useDisplays();
  const [openMenu, setOpenMenu] = useState<RailPopoverMenu | null>(null);
  const [failed, setFailed] = useState(false);
  const micRef = useRef<HTMLButtonElement>(null);
  const displayRef = useRef<HTMLButtonElement>(null);
  const openMenuRef = useRef(openMenu);
  openMenuRef.current = openMenu;
  const lastSent = useRef<string>("");

  // --- the microphone ---------------------------------------------------
  const micPickable = isRunning && captureState.mic !== "available";
  const micLive = captureState.mic === "active";
  const pinnedMic = snapshot.micDeviceId ?? "";
  const pinnedInput = inputs.find((input) => input.deviceId === pinnedMic);
  const micName = (() => {
    if (!micPickable) return t("widget.micOff");
    if (pinnedInput) {
      return (
        pinnedInput.label ||
        t("widget.sourceUnnamedMic", { number: inputs.indexOf(pinnedInput) + 1 })
      );
    }
    return pinnedMic ? t("railPopover.micSaved") : t("widget.sourceDefault");
  })();

  const micContent = useMemo<RailPopoverMicContent>(
    () => ({
      menu: "mic",
      devices: inputs.map((input) => ({ id: input.deviceId, label: input.label })),
      selectedId: pinnedMic || null,
      // Capture is pinned to a device the OS no longer lists. Settings keep only
      // its id, never a name, so the row is called "Saved microphone".
      unavailable: pinnedMic && !pinnedInput ? { id: pinnedMic } : null,
      level: quantise(micLevel),
      live: micLive,
      soundSettings: platform === "mac",
    }),
    [inputs, pinnedMic, pinnedInput, micLevel, micLive, platform],
  );

  // --- the display ------------------------------------------------------
  const displayPickable = isRunning && captureState.system !== "available" && displays.length >= 2;
  const chosenDisplayId =
    (isRunning ? snapshot.captureDisplayId : null) ??
    currentSession?.settings.captureDisplayId ??
    null;
  // Only a real match names a screen: an id that is gone, or none picked, reads
  // as the generic label rather than naming one capture may not be pointed at.
  const chosenDisplay = pickDisplay(displays, chosenDisplayId);
  const displayContent = useMemo<RailPopoverContent>(
    () => ({ menu: "display", selectedId: chosenDisplay?.id ?? null }),
    [chosenDisplay?.id],
  );

  const contentFor = useCallback(
    (menu: RailPopoverMenu): RailPopoverContent => (menu === "mic" ? micContent : displayContent),
    [micContent, displayContent],
  );

  // --- open, update, close ---------------------------------------------
  const triggerFor = (menu: RailPopoverMenu): RefObject<HTMLButtonElement | null> =>
    menu === "mic" ? micRef : displayRef;

  const open = (menu: RailPopoverMenu): void => {
    const element = triggerFor(menu).current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const content = contentFor(menu);
    lastSent.current = JSON.stringify(content);
    void window.api.railPopover
      .open({
        anchor: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        content,
      })
      .then((opened) => setOpenMenu(opened ? menu : null));
  };

  const toggle = (menu: RailPopoverMenu): void => {
    if (openMenu === menu) {
      setOpenMenu(null);
      void window.api.railPopover.close();
      return;
    }
    open(menu);
  };

  // Content that changes while a menu is open follows it.
  useEffect(() => {
    if (!openMenu) return;
    const content = contentFor(openMenu);
    const serialised = JSON.stringify(content);
    if (serialised === lastSent.current) return;
    lastSent.current = serialised;
    void window.api.railPopover.update(content);
  }, [openMenu, contentFor]);

  // A menu whose row stopped being pickable (capture ended) has nothing to show.
  const openMenuPickable =
    openMenu === "mic" ? micPickable : openMenu === "display" ? displayPickable : true;
  useEffect(() => {
    if (openMenu && !openMenuPickable) {
      setOpenMenu(null);
      void window.api.railPopover.close();
    }
  }, [openMenu, openMenuPickable]);

  useEffect(() => {
    const unsubscribeClosed = window.api.railPopover.onClosed((reason) => {
      const menu = openMenuRef.current;
      setOpenMenu(null);
      // Esc and a selection hand focus back to the trigger that opened the
      // menu; a click elsewhere leaves focus where the person put it.
      if (menu && (reason === "escape" || reason === "select")) triggerFor(menu).current?.focus();
    });
    const unsubscribeSelected = window.api.railPopover.onSelected((selection) => {
      setFailed(false);
      const run =
        selection.menu === "mic"
          ? captureEngine.switchMic(selection.id)
          : captureEngine.switchDisplay(selection.id);
      void run.then((ok) => setFailed(!ok));
    });
    return () => {
      unsubscribeClosed();
      unsubscribeSelected();
      // The rail collapsing (or the session ending) unmounts this: the menu
      // beside it would be pointing at nothing.
      if (openMenuRef.current) void window.api.railPopover.close();
    };
    // `triggerFor` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className={styles.selectors}>
      <TriggerRow
        testId="widget-mic"
        tone="me"
        icon={Mic}
        caption={t("widget.micSelectorLabel")}
        value={micName}
        open={openMenu === "mic"}
        disabled={!micPickable}
        triggerRef={micRef}
        onToggle={() => toggle("mic")}
        onOpenKey={() => open("mic")}
      >
        {micPickable && (
          <LevelBars
            count={4}
            level={micLevel}
            live={micLive && !micMuted}
            label={t("railPopover.micLevel")}
          />
        )}
      </TriggerRow>
      <TriggerRow
        testId="widget-display"
        tone="screen"
        icon={Monitor}
        caption={t("widget.screenshotsFrom")}
        value={chosenDisplay?.name ?? t("widget.primaryDisplay")}
        open={openMenu === "display"}
        disabled={!displayPickable}
        triggerRef={displayRef}
        onToggle={() => toggle("display")}
        onOpenKey={() => open("display")}
      >
        {chosenDisplay && (
          <span className={styles.triggerChip}>
            {resolutionClass(chosenDisplay.width, chosenDisplay.height, chosenDisplay.scaleFactor)}
          </span>
        )}
      </TriggerRow>
      {failed && (
        <p className={styles.selectorError} role="status">
          {t("widget.sourceSwitchFailed")}
        </p>
      )}
    </section>
  );
}

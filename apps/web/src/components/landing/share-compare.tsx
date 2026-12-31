import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Eye, Ghost, GripVertical, Laptop, Users } from "lucide-react";
import { CallScreen, type ShareMode } from "./call-screen";
import { CallWalkthrough } from "./call-walkthrough";
import { useLanding } from "./copy";
import { SECTION } from "./site-links";
import { VerifiedApps } from "./verified-apps";

const MODES: readonly ShareMode[] = ["hidden", "visible"];

const MIN_SPLIT = 4;
const MAX_SPLIT = 96;
const clampSplit = (value: number) => Math.round(Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, value)));

/**
 * "What you see · what they see": one illustrative call drawn twice and
 * stacked. The bottom layer is the screen the others receive; the top layer,
 * clipped to the left of the handle, is your Mac. With the app's "Visible in
 * screen share" mode off (ADR-0066), Yui is only on the top layer; with it
 * on, Yui is on both, drawn solid with its in-window strip.
 *
 * The handle is a WAI-ARIA slider (arrow keys, Shift for bigger steps,
 * Home/End); the stage itself takes pointer drags. Nothing animates on its
 * own. The server-rendered markup shows the 50/50 split in Hidden mode, so
 * the prerendered page is complete without JavaScript.
 */
export function ShareCompare() {
  const { copy } = useLanding();
  const c = copy.compare;
  const baseId = useId();
  const [mode, setMode] = useState<ShareMode>("hidden");
  const [split, setSplit] = useState(50);
  const dragging = useRef(false);
  const modeRefs = useRef<Record<ShareMode, HTMLButtonElement | null>>({
    hidden: null,
    visible: null,
  });
  const visible = mode === "visible";

  const splitFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) setSplit(clampSplit(((event.clientX - box.left) / box.width) * 100));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    splitFromPointer(event);
  };

  const onSliderKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 4;
    const next =
      event.key === "ArrowLeft" || event.key === "ArrowDown"
        ? split - step
        : event.key === "ArrowRight" || event.key === "ArrowUp"
          ? split + step
          : event.key === "Home"
            ? MIN_SPLIT
            : event.key === "End"
              ? MAX_SPLIT
              : null;
    if (next === null) return;
    event.preventDefault();
    setSplit(clampSplit(next));
  };

  const onModeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const next = mode === "hidden" ? "visible" : "hidden";
    setMode(next);
    modeRefs.current[next]?.focus();
  };

  return (
    <section id={SECTION.demo} className="y-section y-compare" aria-labelledby={`${baseId}-title`}>
      <div className="y-compare-head">
        <div className="y-copy--wide">
          <p className="y-eyebrow y-tone-found">{c.eyebrow}</p>
          <h2 id={`${baseId}-title`} className="y-h2">
            {c.headlineLead} <span className="y-accent y-accent--inline">{c.headlineAccent}</span>
          </h2>
          <p className="y-body">{c.body}</p>
        </div>
        <div className="y-compare-mode">
          <div
            role="radiogroup"
            aria-label={c.modeLabel}
            className="y-segmented"
            onKeyDown={onModeKey}
          >
            {MODES.map((m) => {
              const Icon = m === "hidden" ? Ghost : Eye;
              const checked = mode === m;
              return (
                <button
                  key={m}
                  ref={(el) => {
                    modeRefs.current[m] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className="y-segment"
                  data-mode={m}
                  onClick={() => setMode(m)}
                >
                  <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                  {c[m]}
                </button>
              );
            })}
          </div>
          <p className="y-compare-note" data-mode={mode} aria-live="polite">
            <span aria-hidden="true" />
            {visible ? c.visibleNote : c.hiddenNote}
          </p>
        </div>
      </div>

      <div className="y-compare-labels" aria-hidden="true">
        <span>
          <Laptop size={14} strokeWidth={1.75} />
          {c.youSee}
        </span>
        <span>
          {c.theySee}
          <Users size={14} strokeWidth={1.75} />
        </span>
      </div>

      <figure className="y-compare-figure" aria-label={c.stageLabel}>
        <div
          className="y-compare-stage"
          onPointerDown={onPointerDown}
          onPointerMove={(event) => {
            if (dragging.current) splitFromPointer(event);
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
        >
          <CallScreen side="theirs" mode={mode} />
          <div className="y-compare-mine" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
            <CallScreen side="mine" mode={mode} />
          </div>
          <span className="y-ill-badge y-compare-badge">{copy.illustrative}</span>
          <div className="y-compare-line" style={{ left: `${split}%` }} aria-hidden="true" />
          <div
            role="slider"
            tabIndex={0}
            aria-label={c.sliderLabel}
            aria-valuemin={MIN_SPLIT}
            aria-valuemax={MAX_SPLIT}
            aria-valuenow={split}
            aria-orientation="horizontal"
            className="y-compare-knob"
            style={{ left: `${split}%` }}
            onKeyDown={onSliderKey}
          >
            <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
          </div>
        </div>
        <figcaption className="y-compare-hint">{c.hint}</figcaption>
      </figure>

      <VerifiedApps />
      <CallWalkthrough />
    </section>
  );
}

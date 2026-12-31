import { Eye, Ghost, GripVertical, Laptop, Users } from "lucide-react";
import { CallScreen, type ShareMode } from "@web/components/landing/call-screen";
import { LandingProvider, landingCopy } from "@web/components/landing/copy";

const copy = landingCopy("en").compare;

/** The landing's stage at its own size; the frame shows it at twice that. */
export const STAGE = { left: 256, top: 92, width: 704, scale: 2 } as const;

/** The side the divider leaves almost no room for steps back. */
const labelOpacity = (share: number): number => Math.min(1, 0.3 + Math.max(0, share - 10) / 30);

/**
 * The slider from askyui.app: one call drawn twice, your screen on the left of
 * the divider and what the others receive on the right. There a pointer moves
 * it; here `split`, the percentage given to your side, comes from the frame.
 */
export function ShareSlider({
  split,
  mode,
  modeShown,
  heard,
  answer,
}: {
  split: number;
  mode: ShareMode;
  /** How far the Hidden / Visible control has appeared, from 0 to 1. */
  modeShown: number;
  heard: string;
  answer: string;
}) {
  // The landing's title names a call provider, which these videos do not do.
  const text = { callTitle: "Acme renewal", heard, answer };
  return (
    <LandingProvider locale="en">
      <div
        className="y-site compare"
        data-answer={answer ? "shown" : "waiting"}
        style={{
          position: "absolute",
          left: STAGE.left,
          top: STAGE.top,
          width: STAGE.width,
          minHeight: 0,
          overflow: "visible",
          background: "none",
          transform: `scale(${STAGE.scale})`,
          transformOrigin: "0 0",
        }}
      >
        <div
          className="y-compare-labels"
          style={{ position: "absolute", left: 0, right: 0, top: -31, margin: 0, fontSize: 17 }}
        >
          <span style={{ opacity: labelOpacity(split) }}>
            <Laptop size={17} strokeWidth={1.75} />
            {copy.youSee}
          </span>
          <span style={{ opacity: labelOpacity(100 - split) }}>
            {copy.theySee}
            <Users size={17} strokeWidth={1.75} />
          </span>
        </div>
        <div
          className="y-segmented"
          style={{
            position: "absolute",
            left: "50%",
            top: -40,
            padding: 3,
            opacity: modeShown,
            transform: `translate(-50%, ${(1 - modeShown) * -8}px)`,
          }}
        >
          {(["hidden", "visible"] as const).map((option) => {
            const Icon = option === "hidden" ? Ghost : Eye;
            return (
              <span
                key={option}
                className="y-segment"
                role="radio"
                aria-checked={mode === option}
                data-mode={option}
                style={{ height: 28 }}
              >
                <Icon size={14} strokeWidth={1.75} />
                {copy[option]}
              </span>
            );
          })}
        </div>
        <div className="y-compare-stage">
          <CallScreen side="theirs" mode={mode} text={text} />
          <div className="y-compare-mine" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
            <CallScreen side="mine" mode={mode} text={text} />
          </div>
          <div className="y-compare-line" style={{ left: `${split}%` }} />
          <div className="y-compare-knob" style={{ left: `${split}%`, top: "84%" }}>
            <GripVertical size={16} strokeWidth={1.75} />
          </div>
        </div>
      </div>
    </LandingProvider>
  );
}

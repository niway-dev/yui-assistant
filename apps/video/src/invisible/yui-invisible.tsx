import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { landingCopy } from "@web/components/landing/copy";
import { Caption, IllustrativeLabel } from "../stage/caption";
import { EndCard } from "../stage/end-card";
import { useSettledFrame } from "../stage/settle";
import { ShareSlider } from "../stage/share-slider";
import { enter, linear, mix, ramp, sec, wordsUpTo } from "../theme";

const { heard: HEARD, answer: ANSWER } = landingCopy("en").compare;

/** The script, in frames. */
const T = {
  toYours: sec(1.8),
  heard: sec(2.6),
  answer: sec(3.4),
  answered: sec(4.8),
  toTheirs: sec(6.2),
  toBoth: sec(9.4),
  mode: sec(10.4),
  click: sec(11.6),
  toTheirsAgain: sec(12.6),
  toBothAgain: sec(14.8),
  end: sec(16.4),
} as const;

export const INVISIBLE_FRAMES = sec(19.4);

/** Each move of the divider: when it starts, how long it takes, where it stops. */
const MOVES = [
  { at: T.toYours, frames: 26, to: 97 },
  { at: T.toTheirs, frames: 40, to: 3 },
  { at: T.toBoth, frames: 30, to: 50 },
  { at: T.toTheirsAgain, frames: 34, to: 3 },
  { at: T.toBothAgain, frames: 30, to: 50 },
] as const;

const splitAt = (frame: number): number =>
  MOVES.reduce(
    (split, move) => mix(split, move.to, ramp(frame, move.at, move.at + move.frames)),
    50,
  );

/** The pointer that turns Yui visible: it comes in, clicks, and leaves. */
function Pointer({ frame }: { frame: number }) {
  const travel = ramp(frame, T.mode + 6, T.click - 4);
  const press = interpolate(frame, [T.click - 4, T.click, T.click + 5], [1, 0.84, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const opacity = enter(frame, T.mode + 4) * (1 - ramp(frame, T.click + 14, T.click + 24));
  if (frame < T.mode || opacity <= 0) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      width={62}
      style={{
        position: "absolute",
        left: mix(1240, 1040, travel),
        top: mix(330, 44, travel),
        opacity,
        transformOrigin: "20% 10%",
        transform: `scale(${press})`,
      }}
    >
      <path
        d="M5 2.5 L5 19 L9.4 15.2 L12.2 21.4 L15 20.2 L12.2 14.2 L18 13.8 Z"
        fill="#111111"
        stroke="#ffffff"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Yui is on your screen and not on the one you share, until you decide it
 * should be. The divider does the telling: it crosses Yui, and Yui is gone.
 */
export function YuiInvisible() {
  const frame = useCurrentFrame();
  const ready = useSettledFrame();
  if (!ready) return null;

  return (
    <AbsoluteFill
      style={{
        background:
          "radial-gradient(900px 620px at 6% 0%, rgba(255, 30, 140, 0.2), transparent), radial-gradient(1000px 700px at 92% 4%, rgba(108, 43, 255, 0.3), transparent), #0e1013",
        color: "#f2f2f4",
        fontFamily: "var(--font-sans)",
      }}
    >
      <AbsoluteFill style={{ opacity: 1 - ramp(frame, T.end - 10, T.end + 4) }}>
        <ShareSlider
          split={splitAt(frame)}
          mode={frame >= T.click ? "visible" : "hidden"}
          modeShown={enter(frame, T.mode)}
          heard={wordsUpTo(HEARD, 0.4 + 0.6 * linear(frame, 0, T.heard))}
          answer={
            frame < T.answer
              ? ""
              : wordsUpTo(ANSWER, 0.1 + 0.9 * linear(frame, T.answer, T.answered))
          }
        />
        <Pointer frame={frame} />
      </AbsoluteFill>
      <Caption text="You see Yui. They don’t." from={-30} to={T.toYours + 14} />
      <Caption
        text="It listens and answers while you share."
        from={T.toYours + 16}
        to={T.toTheirs}
      />
      <Caption text="This is what they see." from={T.toTheirs + 10} to={T.mode - 6} />
      <Caption text="Hidden by default. Visible when you want." from={T.mode} to={T.end} />
      <EndCard from={T.end} />
      <IllustrativeLabel />
    </AbsoluteFill>
  );
}

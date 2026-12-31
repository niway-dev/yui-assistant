import { useCurrentFrame } from "remotion";
import { enter, ramp } from "../theme";

/** One line under the picture, large enough to read on a phone with the sound off. */
export function Caption({ text, from, to }: { text: string; from: number; to: number }) {
  const frame = useCurrentFrame();
  if (frame < from || frame >= to) return null;
  const shown = enter(frame, from) * (1 - ramp(frame, to - 8, to));
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 908,
        textAlign: "center",
        fontSize: 70,
        fontWeight: 600,
        letterSpacing: "-0.03em",
        lineHeight: 1.2,
        opacity: shown,
        transform: `translateY(${(1 - enter(frame, from)) * 24}px)`,
      }}
    >
      {text}
    </div>
  );
}

/** The videos are staged, so every one says so for as long as it runs. */
export function IllustrativeLabel() {
  return (
    <div
      style={{
        position: "absolute",
        right: 40,
        bottom: 26,
        fontSize: 24,
        fontWeight: 500,
        color: "var(--ov-t3)",
      }}
    >
      Illustrative example
    </div>
  );
}

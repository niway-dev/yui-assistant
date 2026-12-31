import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { IllustrativeLabel } from "../stage/caption";
import { EndCard } from "../stage/end-card";
import { useSettledFrame } from "../stage/settle";
import { sec } from "../theme";
import { FEATURES_FRAMES, FeaturesScene } from "./features-scene";
import { SLIDER_END, SliderScene } from "./slider-scene";

const END = SLIDER_END + FEATURES_FRAMES;

export const DEMO_FRAMES = END + sec(3);

/** The whole product in one take: only you see Yui, and here is what you can ask it. */
export function YuiDemo() {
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
      {frame < SLIDER_END && <SliderScene />}
      <Sequence from={SLIDER_END} durationInFrames={FEATURES_FRAMES}>
        <FeaturesScene />
      </Sequence>
      <EndCard from={END} />
      <IllustrativeLabel />
    </AbsoluteFill>
  );
}

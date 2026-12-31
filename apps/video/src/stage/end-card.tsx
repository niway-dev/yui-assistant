import { AbsoluteFill, useCurrentFrame } from "remotion";
import { YuiFace } from "@renderer/ui/yui-face";
import { enter } from "../theme";

export function EndCard({ from }: { from: number }) {
  const frame = useCurrentFrame();
  if (frame < from) return null;
  const face = enter(frame, from + 4);
  const words = enter(frame, from + 12);
  return (
    <AbsoluteFill
      style={{ alignItems: "center", justifyContent: "center", opacity: enter(frame, from) }}
    >
      <div style={{ transform: `scale(${0.8 + face * 0.2})`, opacity: face }}>
        <YuiFace size={280} state="idle" />
      </div>
      <div
        style={{
          marginTop: 28,
          fontSize: 132,
          fontWeight: 650,
          letterSpacing: "-0.045em",
          lineHeight: 1.1,
          opacity: words,
        }}
      >
        Yui for Mac
      </div>
      <div style={{ marginTop: 14, fontSize: 52, opacity: words }}>
        Live speech to text. The AI you choose.
      </div>
      <div style={{ marginTop: 30, fontSize: 68, color: "var(--ring)", opacity: words }}>
        askyui.app
      </div>
    </AbsoluteFill>
  );
}

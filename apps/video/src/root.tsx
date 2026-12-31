import { Composition } from "remotion";
import { DEMO_FRAMES, YuiDemo } from "./demo/yui-demo";
import { FPS, HEIGHT, WIDTH } from "./theme";

export function Root() {
  return (
    <Composition
      id="YuiDemo"
      component={YuiDemo}
      durationInFrames={DEMO_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
}

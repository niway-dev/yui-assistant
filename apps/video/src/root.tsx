import { Composition } from "remotion";
import { INVISIBLE_FRAMES, YuiInvisible } from "./invisible/yui-invisible";
import { FPS, HEIGHT, WIDTH } from "./theme";

export function Root() {
  return (
    <Composition
      id="YuiInvisible"
      component={YuiInvisible}
      durationInFrames={INVISIBLE_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
}

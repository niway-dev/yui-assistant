# video

Remotion project that renders Yui's product videos from the landing's and the desktop app's own
components. The code
is the source of truth: rendered files go to `out/`, which git ignores, because any commit can
render them again.

| Composition | Length | What it shows                                                                                                              |
| ----------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| `YuiDemo`   | 31.4 s | Yui is on your screen and not in what the others receive; then a fact, code and a screen, each answered by the AI you pick |

1920x1080, 30 fps, English, no sound yet.

## Scripts

Run from `apps/video`, after `bun install` at the repository root.

```bash
bun run studio                   # preview and scrub in Remotion Studio
bun run render:demo              # out/yui-demo.mp4
bun run still:demo --frame=510   # one frame to out/yui-demo.png
bun run check-types
```

The first render downloads Remotion's own headless Chrome.

## Where things are

- `src/stage/`: what the videos share. `share-slider.tsx` is the landing's comparison slider;
  `yui-runtime.tsx` and `surfaces.tsx` run the desktop's rail and panel for the next videos.
- `src/call.ts`: the invented call for those next videos.
- `src/demo/`: the video. `slider-scene.tsx` is timed by its `T` object, `features-scene.tsx` by its
  `BEATS` list, and `yui-demo.tsx` puts them in order.

How it works, the decisions and the traps are in
[docs/features/demo-videos.md](../../docs/features/demo-videos.md).

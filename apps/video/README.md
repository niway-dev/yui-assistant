# video

Remotion project that renders Yui's product videos from the desktop app's own components. The code
is the source of truth: rendered files go to `out/`, which git ignores, because any commit can
render them again.

| Composition    | Length | What it shows                                                                |
| -------------- | ------ | ---------------------------------------------------------------------------- |
| `YuiInvisible` | 27.6 s | Yui is on your screen and not in what the others receive, until you allow it |

1920x1080, 30 fps, English, no sound yet.

## Scripts

Run from `apps/video`, after `bun install` at the repository root.

```bash
bun run studio                        # preview and scrub in Remotion Studio
bun run render:invisible              # out/yui-invisible.mp4
bun run still:invisible --frame=510   # one frame to out/yui-invisible.png
bun run check-types
```

The first render downloads Remotion's own headless Chrome.

## Where things are

- `src/call.ts`: the invented call. Every word on screen that is not the app's own copy is here.
- `src/stage/`: what every video shares, from the stand-in for `window.api` to the camera.
- `src/invisible/`: the first video. Its timeline is the `T` object at the top of the file.

How it works, the decisions and the traps are in
[docs/features/demo-videos.md](../../docs/features/demo-videos.md).

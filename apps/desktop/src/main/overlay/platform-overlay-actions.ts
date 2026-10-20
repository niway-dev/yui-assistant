// Type-only: erased at build/test time, so this file makes no runtime
// `electron` call and stays unit-testable with no Electron process present —
// it only borrows Electron's own literal-union type for `setAlwaysOnTop`'s
// `level` parameter instead of retyping it by hand (and risking drift from
// what Electron actually declares).
import type { BrowserWindow } from "electron";

type AlwaysOnTopLevel = Parameters<BrowserWindow["setAlwaysOnTop"]>[1];

/**
 * The exact supporting Electron calls the Phase 2 spec names per platform
 * (`09-reimplementation-reference.md` §1), as data rather than direct calls —
 * so the "which calls, with which exact arguments, on which platform"
 * decision is unit-testable without a live `BrowserWindow`. `overlay-window.ts`
 * is the only place that actually invokes these against a real window.
 */
export type PlatformOverlayAction =
  | {
      call: "setAlwaysOnTop";
      args: [flag: boolean, level?: AlwaysOnTopLevel, relativeLevel?: number];
    }
  | {
      call: "setVisibleOnAllWorkspaces";
      args: [
        visible: boolean,
        options: { visibleOnFullScreen: boolean; skipTransformProcessType?: boolean },
      ];
    }
  | { call: "setSkipTaskbar"; args: [skip: boolean] }
  | { call: "setHiddenInMissionControl"; args: [hidden: boolean] };

/**
 * `setContentProtection(true)` (the load-bearing call) is applied separately
 * in `overlay-window.ts`, immediately after construction, per the spec's own
 * framing — never bundled into this list.
 */
export function platformOverlayActions(
  platform: NodeJS.Platform,
): readonly PlatformOverlayAction[] {
  if (platform === "win32") {
    return [
      { call: "setVisibleOnAllWorkspaces", args: [true, { visibleOnFullScreen: true }] },
      { call: "setAlwaysOnTop", args: [true, "screen-saver", 1] },
      { call: "setSkipTaskbar", args: [true] },
    ];
  }

  if (platform === "darwin") {
    return [
      { call: "setAlwaysOnTop", args: [true] },
      // `skipTransformProcessType`: left to its default, this call turns the
      // whole *process* into a UIElement application — no Dock icon, no entry
      // in the Cmd+Tab switcher — and it runs when the window is constructed,
      // i.e. at launch. That made the app unreachable from the switcher while
      // someone was only configuring it. The window-level collection
      // behaviours are all this call keeps; the process-level transformation
      // now follows the session lifecycle instead (`AppSwitcherPresence` in
      // `windows/window-router.ts`).
      {
        call: "setVisibleOnAllWorkspaces",
        args: [true, { visibleOnFullScreen: true, skipTransformProcessType: true }],
      },
      { call: "setHiddenInMissionControl", args: [true] },
    ];
  }

  // Linux: the spec names only Windows and macOS explicitly. Electron's own
  // docs (checked while implementing this, not carried over from any old
  // repository) scope `setSkipTaskbar` and `setHiddenInMissionControl` to
  // macOS/Windows only, and `setContentProtection` itself to macOS/Windows
  // only — there is no documented Electron API for either on Linux; capture
  // exclusion there is compositor-dependent and outside what this app can
  // control. `setAlwaysOnTop` and `setVisibleOnAllWorkspaces` (macOS/Linux
  // per Electron's docs) are applied as the best available parity, and the
  // gap is recorded in the Phase 2 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) and the manual acceptance
  // checklist rather than silently assumed to work.
  return [
    { call: "setAlwaysOnTop", args: [true] },
    { call: "setVisibleOnAllWorkspaces", args: [true, { visibleOnFullScreen: true }] },
  ];
}

/**
 * Applies what {@link platformOverlayActions} decided, to a real window. The
 * decision and its application are deliberately separate — the decision is
 * pure and tested here without Electron, while this is the one place the
 * calls actually happen, shared by every window that floats over the call.
 */
export function applyPlatformActions(
  window: BrowserWindow,
  actions: readonly PlatformOverlayAction[],
): void {
  for (const action of actions) {
    switch (action.call) {
      case "setAlwaysOnTop":
        window.setAlwaysOnTop(...action.args);
        break;
      case "setVisibleOnAllWorkspaces":
        window.setVisibleOnAllWorkspaces(...action.args);
        break;
      case "setSkipTaskbar":
        window.setSkipTaskbar(...action.args);
        break;
      case "setHiddenInMissionControl":
        window.setHiddenInMissionControl(...action.args);
        break;
    }
  }
}

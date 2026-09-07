import type { AppSurface } from "@shared/types";

/**
 * The subset of `BrowserWindow` this module needs — narrowed so tests can
 * pass a plain fake instead of a live Electron window.
 */
export interface RendererTarget {
  loadURL(url: string): Promise<void>;
  loadFile(path: string, options?: { query?: Record<string, string> }): Promise<void>;
}

export interface LoadRendererOptions {
  surface: AppSurface;
  isDev: boolean;
  devServerUrl: string | undefined;
  rendererIndexPath: string;
  acceptanceMarkerColor?: string | undefined;
}

/**
 * Decides what a window loads: the acceptance marker page (test-only, session
 * surface only), the dev server URL with `?surface=`, or the built index with
 * the same query. One renderer bundle, two surfaces — every window reads
 * `?surface=…` from its own URL to know which one it is (`@shared/types`'s
 * `AppSurface`/`resolveSurface`).
 *
 * This function only *chooses* the URL — the `setWindowOpenHandler` external-
 * URL denial stays in the caller's adapter, since it needs `shell`.
 */
export function loadRenderer(target: RendererTarget, options: LoadRendererOptions): void {
  // Test fixture for the Phase 2 acceptance harness (`e2e/overlay-acceptance/`):
  // paints the window edge-to-edge with a single solid, caller-chosen colour
  // instead of the app UI, so a separate-process `desktopCapturer` capture has
  // an unambiguous, deterministic thing to look for. Scoped to the session
  // surface — the one surface the acceptance harness actually captures.
  if (options.surface === "session" && options.acceptanceMarkerColor) {
    const html = `<body style="margin:0;width:100vw;height:100vh;background:${encodeURIComponent(options.acceptanceMarkerColor)}"></body>`;
    void target.loadURL(`data:text/html,${html}`);
    return;
  }

  if (options.isDev && options.devServerUrl) {
    const url = new URL(options.devServerUrl);
    url.searchParams.set("surface", options.surface);
    void target.loadURL(url.toString());
  } else {
    void target.loadFile(options.rendererIndexPath, { query: { surface: options.surface } });
  }
}

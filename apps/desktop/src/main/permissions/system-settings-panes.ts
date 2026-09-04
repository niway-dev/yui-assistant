import type { PermissionKind } from "@shared/types";

/**
 * Deep-link URLs per kind and platform, as pure data — mirrors
 * `platform-overlay-actions.ts`'s "the exact per-platform decision is data,
 * not a function that reaches for `electron` itself" shape. Adapted from
 * Kaipu's `MAC_PANES`/`WINDOWS_PANES` (`src/main/permissions.ts`), reused per
 * `docs/adr/0005-kaipu-reuse-approval.md` — `camera` dropped, this product
 * has no camera feature.
 */
type PanePerKind = Partial<Record<PermissionKind, string>>;

const MAC_PANES: PanePerKind = {
  microphone: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  screen: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
};

const WINDOWS_PANES: PanePerKind = {
  microphone: "ms-settings:privacy-microphone",
  // Windows does not gate screen capture at all — there is no pane to open.
};

/** `null` when this platform has no settings pane for the kind (nothing to deep-link to, e.g. Windows + screen, or any other platform). */
export function settingsPaneFor(kind: PermissionKind, platform: NodeJS.Platform): string | null {
  if (platform === "darwin") return MAC_PANES[kind] ?? null;
  if (platform === "win32") return WINDOWS_PANES[kind] ?? null;
  return null;
}

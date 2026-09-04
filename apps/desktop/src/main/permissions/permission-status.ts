import type { PermissionKind, PermissionState, PermissionStatus } from "@shared/types";

/**
 * The pure decision: what does this platform's raw permission reality map to?
 * Kept free of any `electron` import — `getMediaAccessStatus` is passed in as
 * a function rather than called on `systemPreferences` directly — so this,
 * the part of the permission subsystem that actually decides what the user
 * sees, is unit-testable without a live Electron process. Mirrors
 * `shouldEnableContentProtection`'s "take dependencies as parameters" shape
 * (`src/main/overlay/content-protection-gate.ts`).
 *
 * Shape adapted from Kaipu's `checkPermission`/`checkAllPermissions`
 * (`kaipu-record-monorepo`'s `src/main/permissions.ts`), reused per
 * `docs/adr/0005-kaipu-reuse-approval.md` — adapted to a four-state
 * `PermissionState` instead of Kaipu's boolean, and with `camera` dropped
 * (this product has no camera feature).
 */
export interface RawPermissionInputs {
  platform: NodeJS.Platform;
  /** `systemPreferences.getMediaAccessStatus`'s real return value, as a string — never re-typed here, so an Electron-added state (e.g. a future macOS status) degrades gracefully instead of failing to compile. */
  getMediaAccessStatus: (kind: PermissionKind) => string;
}

const NATIVE_TO_STATE: Readonly<Record<string, PermissionState>> = {
  granted: "granted",
  denied: "denied",
  // macOS's own `MediaAccessStatus` includes `restricted` (e.g. parental
  // controls) — functionally the same as `denied` from this app's
  // perspective: it must not claim to be recording either way.
  restricted: "denied",
  "not-determined": "not-determined",
};

/**
 * Real-world platform gating, per Electron's own `systemPreferences` docs:
 *
 * - Screen recording is gated on macOS only. Windows and Linux never block
 *   it, so there is nothing to "grant" — reads `granted` there, same as
 *   Kaipu's own `checkPermission` treats it (a boolean `true`), just spelled
 *   as this richer type's success state rather than a second, unused
 *   `unavailable` meaning "not gated." See `PermissionState`'s own doc
 *   comment (`src/shared/types/capture.ts`) for why `unavailable` is
 *   reserved rather than used here.
 * - Microphone gating exists on macOS and Windows (`getMediaAccessStatus`
 *   covers both); every other platform reads `granted`.
 */
export function checkPermission(
  kind: PermissionKind,
  inputs: RawPermissionInputs,
): PermissionState {
  const isMac = inputs.platform === "darwin";
  const isWindows = inputs.platform === "win32";

  if (kind === "screen" && !isMac) return "granted";
  if (!isMac && !isWindows) return "granted";

  try {
    const raw = inputs.getMediaAccessStatus(kind);
    // An OS-reported value this app doesn't recognise (e.g. a future macOS
    // status) never hard-blocks the user — matches Kaipu's own "don't
    // hard-block on an unrecognised value" comment.
    return NATIVE_TO_STATE[raw] ?? "granted";
  } catch {
    // A throw here means this OS version doesn't support the call at all.
    // Assume the worst only where the real gate genuinely exists (macOS);
    // elsewhere, don't block on a call that was never expected to work.
    return isMac ? "denied" : "granted";
  }
}

export function checkAllPermissions(inputs: RawPermissionInputs): PermissionStatus {
  return {
    microphone: checkPermission("microphone", inputs),
    screen: checkPermission("screen", inputs),
  };
}

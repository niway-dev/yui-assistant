import { desktopCapturer, shell, systemPreferences } from "electron";
import type { PermissionKind, PermissionStatus } from "@shared/types";
import {
  checkAllPermissions,
  checkPermission,
  type RawPermissionInputs,
} from "./permission-status";
import { settingsPaneFor } from "./system-settings-panes";

/**
 * The live Electron wiring behind `permissions:*` (`src/main/ipc/permissions.ipc.ts`).
 * Shape adapted from Kaipu's `checkPermissions`/`requestPermission`/
 * `openSystemSettings` (`kaipu-record-monorepo`'s `src/main/permissions.ts`),
 * reused per `docs/adr/0005-kaipu-reuse-approval.md`. The pure decision logic
 * lives in `permission-status.ts`/`system-settings-panes.ts`; this file's own
 * job is narrower — call the real `systemPreferences`/`desktopCapturer`/
 * `shell` APIs those modules cannot reach on their own, which is why it (like
 * `global-shortcuts.ts`) needs `vi.mock("electron", …)` rather than a plain
 * unit test.
 *
 * Principle from `09-reimplementation-reference.md` §2/Onboarding: clicking
 * "Grant" always does something visible.
 *   - macOS shows a native prompt only when a kind is `not-determined`
 *     (`askForMediaAccess` for the microphone; a `desktopCapturer` nudge for
 *     screen — it has no prompt API of its own). Once denied, the only
 *     recourse is System Settings, and macOS does not apply that change
 *     until the app restarts (a real OS limitation, not a bug here).
 *   - Windows has no `askForMediaAccess`; the microphone pane is deep-linked
 *     directly. Screen is never gated on Windows, so there is nothing to ask.
 *   - Every other platform reads `granted` for both kinds — see
 *     `permission-status.ts`.
 */
function rawInputs(): RawPermissionInputs {
  return {
    platform: process.platform,
    getMediaAccessStatus: (kind) => systemPreferences.getMediaAccessStatus(kind),
  };
}

export function checkPermissions(): PermissionStatus {
  return checkAllPermissions(rawInputs());
}

async function openSettingsPane(kind: PermissionKind): Promise<void> {
  const pane = settingsPaneFor(kind, process.platform);
  if (pane) await shell.openExternal(pane);
}

export async function requestPermission(kind: PermissionKind): Promise<PermissionStatus> {
  const inputs = rawInputs();
  const current = checkPermission(kind, inputs);

  if (current === "granted") return checkAllPermissions(inputs);

  try {
    if (inputs.platform === "darwin" && current === "not-determined") {
      if (kind === "microphone") {
        await systemPreferences.askForMediaAccess("microphone");
      } else {
        // Screen recording has no prompt API on macOS — a minimal
        // enumeration is what actually triggers the OS's native dialog the
        // first time. The thumbnail itself is discarded; only the side
        // effect (the prompt) matters here.
        await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 1, height: 1 },
        });
      }
    }

    // Couldn't prompt (already decided, no prompt API, or a platform with no
    // native prompt at all): send the user to System Settings so they can
    // flip it by hand.
    if (checkPermission(kind, rawInputs()) !== "granted") {
      await openSettingsPane(kind);
    }
  } catch (error) {
    console.error(`failed to request permission "${kind}"`, error);
  }

  // Always the re-read state, never the assumed outcome of the attempt above.
  return checkAllPermissions(rawInputs());
}

export async function openSystemSettings(kind: PermissionKind): Promise<void> {
  await openSettingsPane(kind);
}

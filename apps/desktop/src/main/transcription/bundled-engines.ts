import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Where the engines shipped inside the signed app live (ADR-0024): electron-builder
 * copies `apps/desktop/engines/` to `Contents/Resources/engines/` through
 * `extraResources`, outside the asar, so the binaries can be spawned directly.
 *
 * Takes `resourcesPath` rather than importing Electron, so the lookup stays
 * testable. `process.resourcesPath` is undefined under Vitest and points at the
 * Electron distribution's own `Resources/` in a development run, which holds no
 * `engines/` directory — both fall through to the `userData` layout.
 */
export function bundledEnginesDirectory(
  resourcesPath: string | undefined = process.resourcesPath,
): string | null {
  return resourcesPath ? join(resourcesPath, "engines") : null;
}

/**
 * The bundled path when the app ships it, else the development path under
 * `userData`. The development path is also what a missing engine is reported
 * against, since `bun run setup:local` is the only thing that can fill it.
 */
export function preferBundled(bundledPath: string | null, userDataPath: string): string {
  return bundledPath !== null && existsSync(bundledPath) ? bundledPath : userDataPath;
}

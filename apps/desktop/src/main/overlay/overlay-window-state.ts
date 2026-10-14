import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * The floor this window is never allowed to shrink below, in either
 * dimension — part of the contract per `docs/execution-plan.md` Phase 2
 * ("Window state not to forget"), not a cosmetic default. Applied both to
 * `BrowserWindow`'s own `minWidth`/`minHeight` (so a user can't drag it
 * smaller) and here, so a hand-edited or corrupted state file can't put the
 * window below the floor either.
 */
export const MIN_WINDOW_SIZE = { width: 320, height: 240 } as const;

/** Used only when no state file exists yet (first launch). */
const DEFAULT_BOUNDS: OverlayWindowBounds = { width: 420, height: 640 };

export interface OverlayWindowBounds {
  width: number;
  height: number;
  /** Omitted (rather than persisted as 0/0) until the window has actually moved once — Electron centers a window with no `x`/`y`. */
  x?: number;
  y?: number;
  /**
   * The panel only: the person put it somewhere by hand, so rail changes must
   * stop moving it and hide/show must bring it back where they left it. Absent
   * (not `false`) until it has happened once, like `x`/`y`.
   */
  moved?: boolean;
}

/**
 * Persists the overlay window's size and position between launches — a
 * required part of the Phase 2 contract, not polish. Takes the file path
 * instead of calling `app.getPath("userData")` itself, mirroring
 * `SettingsStore` (`src/main/infrastructure/settings-store.ts`), so it stays
 * free of Electron and unit-testable against a temp directory.
 */
export class OverlayWindowStateStore {
  private cache: OverlayWindowBounds;

  constructor(
    private readonly filePath: string,
    private readonly defaults: OverlayWindowBounds = DEFAULT_BOUNDS,
  ) {
    this.cache = this.read();
  }

  get(): OverlayWindowBounds {
    return { ...this.cache };
  }

  update(bounds: OverlayWindowBounds): OverlayWindowBounds {
    this.cache = sanitize(bounds, this.defaults);
    this.write(this.cache);
    return this.get();
  }

  private read(): OverlayWindowBounds {
    if (!existsSync(this.filePath)) return { ...this.defaults };
    try {
      return sanitize(JSON.parse(readFileSync(this.filePath, "utf8")), this.defaults);
    } catch {
      // A corrupt or hand-edited file must not stop the app from launching;
      // fall back to defaults and let the next write heal it.
      return { ...this.defaults };
    }
  }

  private write(bounds: OverlayWindowBounds): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    // Write-then-rename: a crash mid-write leaves the previous file intact
    // rather than a truncated one.
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(bounds, null, 2)}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}

/** Coerce unknown persisted data into valid bounds, enforcing the MIN_WINDOW_SIZE floor field by field. */
function sanitize(raw: unknown, defaults: OverlayWindowBounds): OverlayWindowBounds {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const width = Math.max(numberOr(value.width, defaults.width), MIN_WINDOW_SIZE.width);
  const height = Math.max(numberOr(value.height, defaults.height), MIN_WINDOW_SIZE.height);
  const x = finiteNumberOrUndefined(value.x);
  const y = finiteNumberOrUndefined(value.y);
  return {
    width,
    height,
    ...(x !== undefined ? { x } : {}),
    ...(y !== undefined ? { y } : {}),
    ...(value.moved === true ? { moved: true } : {}),
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function finiteNumberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

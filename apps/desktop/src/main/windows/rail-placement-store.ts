import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  placementFor,
  remember,
  sanitizeRailMemory,
  type RailMemory,
  type RailPlacement,
} from "./rail-placement";

/**
 * Persists where the person put the rail, per display (`{ [displayId]: { side,
 * y } }`) and which display it lives on. A small store of its own next to the
 * widget's bounds store: the widget's window size is derived and its
 * position is now derived too, so nothing in `overlay-window.json` describes
 * the rail any more.
 *
 * Takes the file path rather than calling `app.getPath`, the same split
 * `OverlayWindowStateStore` uses, so it is unit-testable against a temp dir.
 */
export class RailPlacementStore {
  private memory: RailMemory;

  constructor(private readonly filePath: string) {
    this.memory = this.read();
  }

  get(): RailMemory {
    return this.memory;
  }

  placementFor(displayId: string): RailPlacement {
    return placementFor(this.memory, displayId);
  }

  /** The person put the rail here: remember it, and make this display its home. */
  remember(displayId: string, placement: RailPlacement): void {
    this.memory = remember(this.memory, displayId, placement);
    this.write();
  }

  private read(): RailMemory {
    if (!existsSync(this.filePath)) return sanitizeRailMemory(undefined);
    try {
      return sanitizeRailMemory(JSON.parse(readFileSync(this.filePath, "utf8")));
    } catch {
      // A corrupt file must not stop the app launching; the next write heals it.
      return sanitizeRailMemory(undefined);
    }
  }

  private write(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.memory, null, 2)}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSessionEventLog,
  resolveSessionEventLogPath,
  SESSION_EVENTS_FILENAME,
} from "./session-event-log";

let userData: string;

beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "overlay-desktop-session-event-log-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("resolveSessionEventLogPath", () => {
  it("resolves to a single fixed file under userData, matching every other top-level store", () => {
    expect(resolveSessionEventLogPath(userData)).toBe(join(userData, SESSION_EVENTS_FILENAME));
  });
});

describe("createSessionEventLog", () => {
  it("reads an empty array before anything has been appended", async () => {
    const log = createSessionEventLog(resolveSessionEventLogPath(userData));
    await expect(log.readAll()).resolves.toEqual([]);
  });

  it("appends are visible on the next readAll, in order", async () => {
    const log = createSessionEventLog(resolveSessionEventLogPath(userData));
    const first: SessionEvent = { t: 1, kind: "screen", imageRef: "screenshots/a.png" };
    const second: SessionEvent = { t: 2, kind: "screen", imageRef: "screenshots/b.png" };

    await log.append(first);
    await log.append(second);

    await expect(log.readAll()).resolves.toEqual([first, second]);
  });

  it("two independently created logs over the same path see each other's appends (one file, one truth)", async () => {
    const path = resolveSessionEventLogPath(userData);
    const writer = createSessionEventLog(path);
    const reader = createSessionEventLog(path);

    const event: SessionEvent = { t: 1, kind: "screen", imageRef: "screenshots/a.png" };
    await writer.append(event);

    await expect(reader.readAll()).resolves.toEqual([event]);
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  checkAllPermissions,
  checkPermission,
  type RawPermissionInputs,
} from "./permission-status";

function inputs(
  platform: NodeJS.Platform,
  raw: string | ((kind: string) => string) = "granted",
): RawPermissionInputs & { getMediaAccessStatus: ReturnType<typeof vi.fn> } {
  const getMediaAccessStatus = vi.fn((kind: string) =>
    typeof raw === "function" ? raw(kind) : raw,
  );
  return { platform, getMediaAccessStatus } as unknown as RawPermissionInputs & {
    getMediaAccessStatus: ReturnType<typeof vi.fn>;
  };
}

describe("checkPermission", () => {
  it.each(["granted", "denied", "not-determined"] as const)(
    "maps macOS microphone %s straight through",
    (raw) => {
      expect(checkPermission("microphone", inputs("darwin", raw))).toBe(raw);
    },
  );

  it("maps macOS 'restricted' to denied — parental controls must not read as recording", () => {
    expect(checkPermission("microphone", inputs("darwin", "restricted"))).toBe("denied");
  });

  it("falls back to granted for an unrecognised macOS status rather than hard-blocking", () => {
    expect(checkPermission("microphone", inputs("darwin", "unknown"))).toBe("granted");
  });

  it("reads macOS getMediaAccessStatus('denied') as denied, never granted", () => {
    expect(checkPermission("microphone", inputs("darwin", "denied"))).toBe("denied");
  });

  it("treats a throw from getMediaAccessStatus on macOS as denied (the real gate exists there)", () => {
    const raw: RawPermissionInputs = {
      platform: "darwin",
      getMediaAccessStatus: () => {
        throw new Error("unsupported on this macOS version");
      },
    };
    expect(checkPermission("microphone", raw)).toBe("denied");
  });

  it("treats a throw from getMediaAccessStatus on a non-macOS platform as granted", () => {
    const raw: RawPermissionInputs = {
      platform: "win32",
      getMediaAccessStatus: () => {
        throw new Error("unsupported");
      },
    };
    expect(checkPermission("microphone", raw)).toBe("granted");
  });

  it("gates screen recording on macOS", () => {
    expect(checkPermission("screen", inputs("darwin", "denied"))).toBe("denied");
    expect(checkPermission("screen", inputs("darwin", "granted"))).toBe("granted");
  });

  it("never gates screen recording on Windows, and never calls getMediaAccessStatus for it", () => {
    const i = inputs("win32", "denied");
    expect(checkPermission("screen", i)).toBe("granted");
    expect(i.getMediaAccessStatus).not.toHaveBeenCalled();
  });

  it("gates the microphone on Windows via getMediaAccessStatus", () => {
    expect(checkPermission("microphone", inputs("win32", "denied"))).toBe("denied");
    expect(checkPermission("microphone", inputs("win32", "granted"))).toBe("granted");
  });

  it("never gates either kind on a platform that is neither macOS nor Windows", () => {
    const i = inputs("linux", "denied");
    expect(checkPermission("microphone", i)).toBe("granted");
    expect(checkPermission("screen", i)).toBe("granted");
    expect(i.getMediaAccessStatus).not.toHaveBeenCalled();
  });
});

describe("checkAllPermissions", () => {
  it("computes both kinds independently from the same raw status source", () => {
    const raw = (kind: string): string => (kind === "screen" ? "denied" : "granted");
    expect(checkAllPermissions(inputs("darwin", raw))).toEqual({
      microphone: "granted",
      screen: "denied",
    });
  });
});

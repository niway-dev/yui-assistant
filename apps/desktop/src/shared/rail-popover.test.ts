import { describe, expect, it } from "vitest";
import { inferMicMeta, resolutionClass } from "./rail-popover";

describe("inferMicMeta", () => {
  it.each([
    ["MacBook Pro Microphone", "builtIn"],
    ["Built-in Microphone", "builtIn"],
    ["AirPods Pro", "bluetooth"],
    ["Bose QuietComfort", "bluetooth"],
    ["Sony WH-1000XM5", "bluetooth"],
    ["Beats Studio", "bluetooth"],
    ["Some Bluetooth Headset", "bluetooth"],
    ["Cristian's iPhone Microphone", "continuity"],
    ["USB Microphone", "usb"],
    ["Shure MV7 (USB)", "usb"],
  ])("reads %s as %s", (label, expected) => {
    expect(inferMicMeta(label)).toBe(expected);
  });

  it("is case-insensitive", () => {
    expect(inferMicMeta("macbook pro microphone")).toBe("builtIn");
    expect(inferMicMeta("AIRPODS")).toBe("bluetooth");
  });

  it("gives no meta line to a name it cannot place, rather than a wrong one", () => {
    expect(inferMicMeta("Studio Display Microphone")).toBeNull();
    expect(inferMicMeta("")).toBeNull();
  });

  it("prefers the more specific transport where names overlap", () => {
    expect(inferMicMeta("iPhone USB Audio")).toBe("continuity");
    expect(inferMicMeta("MacBook Bluetooth Bridge")).toBe("bluetooth");
  });
});

describe("resolutionClass", () => {
  it("uses physical pixels: logical size times scale factor", () => {
    expect(resolutionClass(2560, 1440, 2)).toBe("5K"); // a 27" 5K display
    expect(resolutionClass(1920, 1080, 2)).toBe("4K"); // scaled 4K panel
    expect(resolutionClass(1512, 982, 2)).toBe("3K"); // 14" laptop panel
    expect(resolutionClass(1920, 1080, 1)).toBe("1080p");
    expect(resolutionClass(2560, 1440, 1)).toBe("1440p");
    expect(resolutionClass(3840, 2160, 2)).toBe("8K");
  });

  it("falls back to the pixel height for small displays", () => {
    expect(resolutionClass(1024, 768, 1)).toBe("768p");
    expect(resolutionClass(1280, 800, 1)).toBe("720p");
  });

  it("treats a missing scale factor as 1", () => {
    expect(resolutionClass(1920, 1080, 0)).toBe("1080p");
  });
});

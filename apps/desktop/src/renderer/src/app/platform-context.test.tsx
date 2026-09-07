import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlatformProvider, usePlatform } from "./platform-context";

describe("PlatformProvider / usePlatform", () => {
  it("returns the platform it was seeded with", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformProvider initialPlatform="windows">{children}</PlatformProvider>
    );
    const { result } = renderHook(() => usePlatform(), { wrapper });

    expect(result.current).toBe("windows");
  });

  it("throws when read outside the provider", () => {
    expect(() => renderHook(() => usePlatform())).toThrow(
      "usePlatform must be used within <PlatformProvider>",
    );
  });
});

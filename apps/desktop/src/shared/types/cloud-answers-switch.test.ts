import { afterEach, describe, expect, it, vi } from "vitest";

async function cloudAnswersAvailable(): Promise<boolean> {
  vi.resetModules();
  return (await import("./ai")).CLOUD_ANSWERS_AVAILABLE;
}

describe("CLOUD_ANSWERS_AVAILABLE (ADR-0068 development escape hatch)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is off by default", async () => {
    expect(await cloudAnswersAvailable()).toBe(false);
  });

  it("turns on with VITE_YUI_CLOUD_ANSWERS=on in a development build", async () => {
    vi.stubEnv("VITE_YUI_CLOUD_ANSWERS", "on");
    vi.stubEnv("DEV", true);
    expect(await cloudAnswersAvailable()).toBe(true);
  });

  it("stays off in a packaged build even with the variable set", async () => {
    vi.stubEnv("VITE_YUI_CLOUD_ANSWERS", "on");
    vi.stubEnv("DEV", false);
    expect(await cloudAnswersAvailable()).toBe(false);
  });

  it("ignores any value other than on", async () => {
    vi.stubEnv("VITE_YUI_CLOUD_ANSWERS", "true");
    vi.stubEnv("DEV", true);
    expect(await cloudAnswersAvailable()).toBe(false);
  });
});

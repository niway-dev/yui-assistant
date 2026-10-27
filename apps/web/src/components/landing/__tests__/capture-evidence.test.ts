import { describe, expect, it } from "vitest";
import { VERIFIED_PROVIDERS, newestCheck, verifiedProviders } from "../capture-evidence";

const row = (provider: string, date: string, result: string, recording: string | null = null) => ({
  provider,
  os: "macOS 26",
  date,
  result,
  recording,
});

describe("verifiedProviders", () => {
  it("claims a provider only when its newest run passed", () => {
    const providers = verifiedProviders([
      row("Zoom", "2026-10-01", "pass"),
      row("Zoom", "2026-10-20", "fail"),
      row("Google Meet", "2026-10-01", "fail"),
      row("Google Meet", "2026-10-21", "pass"),
      row("Webex", "2026-10-21", "not-run"),
    ]);

    expect(providers.map((p) => p.provider)).toEqual(["Google Meet"]);
    expect(providers[0]).toMatchObject({ date: "2026-10-21", os: "macOS 26" });
  });

  it("lets the later row win on the same date", () => {
    expect(
      verifiedProviders([row("Zoom", "2026-10-21", "pass"), row("Zoom", "2026-10-21", "fail")]),
    ).toEqual([]);
  });

  it("orders providers by the ADR-0074 list, then by name", () => {
    const providers = verifiedProviders([
      row("Skype", "2026-10-21", "pass"),
      row("Google Meet", "2026-10-21", "pass"),
      row("Around", "2026-10-21", "pass"),
      row("Zoom", "2026-10-21", "pass"),
    ]);

    expect(providers.map((p) => p.provider)).toEqual(["Zoom", "Google Meet", "Around", "Skype"]);
  });

  it("links only https recordings", () => {
    const [https, http, script] = verifiedProviders([
      row("Zoom", "2026-10-21", "pass", "https://youtu.be/abc"),
      row("Microsoft Teams", "2026-10-21", "pass", "http://youtu.be/abc"),
      row("Google Meet", "2026-10-21", "pass", "javascript:alert(1)"),
    ]);

    expect(https.recording).toBe("https://youtu.be/abc");
    expect(http.recording).toBeNull();
    expect(script.recording).toBeNull();
  });

  it("dates the claim by the newest passing run", () => {
    const providers = verifiedProviders([
      row("Zoom", "2026-10-02", "pass"),
      row("Google Meet", "2026-10-21", "pass"),
    ]);
    expect(newestCheck(providers)).toBe("2026-10-21");
    expect(newestCheck([])).toBeNull();
  });

  it("reads the committed evidence file", () => {
    expect(VERIFIED_PROVIDERS.map((p) => p.provider)).toEqual(["Google Meet"]);
    expect(VERIFIED_PROVIDERS[0]).toMatchObject({ date: "2026-10-21", os: "macOS 26" });
  });
});

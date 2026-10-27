import { describe, expect, it } from "vitest";
import evidence from "../../../../../../docs/evidence/capture-invisibility.json";
import { VERIFIED_PROVIDERS, newestCheck, verifiedProviders } from "../capture-evidence";

const VIDEO = "https://youtu.be/abc";
const row = (provider: string, date: string, result: string, recording: string | null = VIDEO) => ({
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

  it("hides a passing run until it has an https recording", () => {
    const providers = verifiedProviders([
      row("Zoom", "2026-10-21", "pass", VIDEO),
      row("Microsoft Teams", "2026-10-21", "pass", null),
      row("Webex", "2026-10-21", "pass", "http://youtu.be/abc"),
      row("Google Meet", "2026-10-21", "pass", "javascript:alert(1)"),
    ]);

    expect(providers).toEqual([
      { provider: "Zoom", date: "2026-10-21", os: "macOS 26", recording: VIDEO },
    ]);
  });

  it("hides a provider whose newest run has no recording, even if an older one does", () => {
    expect(
      verifiedProviders([
        row("Zoom", "2026-10-01", "pass", VIDEO),
        row("Zoom", "2026-10-21", "pass", null),
      ]),
    ).toEqual([]);
  });

  it("dates the claim by the newest passing run", () => {
    const providers = verifiedProviders([
      row("Zoom", "2026-10-02", "pass"),
      row("Google Meet", "2026-10-21", "pass"),
    ]);
    expect(newestCheck(providers)).toBe("2026-10-21");
    expect(newestCheck([])).toBeNull();
  });

  // Properties, not contents: appending a legitimate row must not break this.
  it("shows every provider of the committed file whose newest run passed with a video, and no other", () => {
    const newestRun = (provider: string) =>
      evidence.rows
        .filter((r) => r.provider === provider)
        .reduce((a, b) => (b.date >= a.date ? b : a));
    const providers = [...new Set(evidence.rows.map((r) => r.provider))];
    const shown = providers.filter((name) => {
      const run = newestRun(name);
      // `String(…)`: while every row's recording is null, JSON typing makes it `null`.
      return run.result === "pass" && String(run.recording ?? "").startsWith("https://");
    });

    expect(VERIFIED_PROVIDERS.map((p) => p.provider).sort()).toEqual(shown.sort());
    for (const claim of VERIFIED_PROVIDERS) {
      expect(newestRun(claim.provider)).toMatchObject({ date: claim.date, os: claim.os });
    }
  });
});

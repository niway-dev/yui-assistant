import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { UpdateReadyBanner } from "./update-ready-banner";
import { UpdatesSection } from "./updates-section";

describe("UpdatesSection (ADR-0061)", () => {
  it("shows the installed version and checks on demand", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      version: "0.2.0",
      updateStatus: { state: "up-to-date", checkedAt: Date.now() },
    });
    renderWithProviders(<UpdatesSection />);

    expect(await screen.findByText("0.2.0 · checked just now")).toBeInTheDocument();
    expect(screen.getByText("You're on the latest version.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(state.updateCheckCalls).toBe(1);
  });

  it("follows the live status from main, with no button while a download runs", async () => {
    const state = installFakeApi({ updateStatus: { state: "checking" } });
    renderWithProviders(<UpdatesSection />);
    await screen.findByText("Checking…");

    act(() => state.emitUpdateStatus({ state: "downloading", version: "0.3.0", percent: 40 }));
    expect(screen.getByText("Downloading 0.3.0 — 40%")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers Restart once a build is ready, and installs it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ updateStatus: { state: "ready", version: "0.3.0" } });
    renderWithProviders(<UpdatesSection />);

    await user.click(await screen.findByRole("button", { name: "Restart to update" }));
    expect(state.updateInstallCalls).toBe(1);
  });

  it("keeps Restart disabled during a session and says when it will install", async () => {
    installFakeApi({
      updateStatus: { state: "ready", version: "0.3.0" },
      currentSession: { sessionId: "s1", profileSlug: "acme" },
    });
    renderWithProviders(<UpdatesSection />);

    expect(await screen.findByRole("button", { name: "Restart to update" })).toBeDisabled();
    expect(
      screen.getByText("0.3.0 is ready. It installs after this session, or when you quit Yui."),
    ).toBeInTheDocument();
  });

  it("offers Try again after a failed check", async () => {
    installFakeApi({
      updateStatus: { state: "error", message: "offline", checkedAt: Date.now() },
    });
    renderWithProviders(<UpdatesSection />);

    expect(await screen.findByText("Couldn't check for updates. offline")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});

describe("UpdateReadyBanner", () => {
  it("renders nothing until a build is ready, then offers Restart", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<UpdateReadyBanner />);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => state.emitUpdateStatus({ state: "ready", version: "0.3.0" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Yui 0.3.0 is ready. Restart to apply it.",
    );
    await user.click(screen.getByRole("button", { name: "Restart to update" }));
    expect(state.updateInstallCalls).toBe(1);
  });
});

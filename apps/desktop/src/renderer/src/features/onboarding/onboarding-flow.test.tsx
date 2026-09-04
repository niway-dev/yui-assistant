import { fireEvent, screen, waitFor } from "@testing-library/react";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingFlow } from "./onboarding-flow";

describe("OnboardingFlow", () => {
  beforeEach(() => {
    installFakeApi({ permissionStatus: { microphone: "granted", screen: "not-determined" } });
  });

  it("starts on the welcome step, before any permission is shown", () => {
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    expect(screen.getByText("Set up Invisible Assistant")).toBeInTheDocument();
    expect(screen.queryByText("Grant")).not.toBeInTheDocument();
  });

  it("shows the real, re-checked microphone status after advancing to that step", async () => {
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    fireEvent.click(screen.getByText("Next"));

    await waitFor(() => expect(screen.getByText("Granted")).toBeInTheDocument());
  });

  it("offers Grant only while there is something to grant — gone once the OS says granted", async () => {
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    fireEvent.click(screen.getByText("Next")); // -> microphone (granted)
    await waitFor(() => expect(screen.getByText("Granted")).toBeInTheDocument());
    expect(screen.queryByText("Grant")).not.toBeInTheDocument();
    // Open System Settings stays: revoking is done there too.
    expect(screen.getByText("Open System Settings")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Next")); // -> screen (not-determined)
    await waitFor(() => expect(screen.getByText("Not requested yet")).toBeInTheDocument());
    expect(screen.getByText("Grant")).toBeInTheDocument();
  });

  it("clicking Grant calls permissions.request and shows exactly what it returns, not an assumption", async () => {
    const state = installFakeApi({
      permissionStatus: { microphone: "granted", screen: "denied" },
    });
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    fireEvent.click(screen.getByText("Next")); // -> microphone
    fireEvent.click(screen.getByText("Next")); // -> screen
    await waitFor(() => expect(screen.getByText("Denied")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Grant"));

    // The fake never silently grants — clicking Grant while the OS status is
    // still "denied" must keep showing "denied", never flip to "granted".
    await waitFor(() => expect(state.requestCalls.screen).toBe(1));
    expect(screen.getByText("Denied")).toBeInTheDocument();
  });

  it("Open System Settings calls the real IPC path with the current step's kind", async () => {
    const state = installFakeApi();
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    fireEvent.click(screen.getByText("Next")); // -> microphone
    fireEvent.click(screen.getByText("Open System Settings"));

    await waitFor(() => expect(state.openSettingsCalls.microphone).toBe(1));
  });

  it("re-checks the current step's status when the window regains focus, e.g. after Open System Settings", async () => {
    const state = installFakeApi({
      permissionStatus: { microphone: "granted", screen: "denied" },
    });
    renderWithProviders(<OnboardingFlow onFinish={vi.fn()} />);

    fireEvent.click(screen.getByText("Next")); // -> microphone
    fireEvent.click(screen.getByText("Next")); // -> screen
    await waitFor(() => expect(screen.getByText("Denied")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Open System Settings"));
    // The grant happens outside this window entirely (System Settings), so
    // only a fresh check on refocus can pick it up — no click inside the app
    // triggers it.
    state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
    fireEvent(window, new Event("focus"));

    await waitFor(() => expect(screen.getByText("Granted")).toBeInTheDocument());
  });

  it("calls onFinish after stepping past the last step", () => {
    const onFinish = vi.fn();
    renderWithProviders(<OnboardingFlow onFinish={onFinish} />);

    fireEvent.click(screen.getByText("Next")); // -> microphone
    fireEvent.click(screen.getByText("Next")); // -> screen
    fireEvent.click(screen.getByText("Next")); // -> done
    fireEvent.click(screen.getByText("Finish"));

    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("Skip calls onFinish immediately from any step, without requiring every permission to be visited", () => {
    const onFinish = vi.fn();
    renderWithProviders(<OnboardingFlow onFinish={onFinish} />);

    fireEvent.click(screen.getByText("Skip for now"));

    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { captureEngine, type CaptureEngineSnapshot } from "./capture-engine";
import { DisplayPicker, MicPicker } from "./source-picker";

vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

const t = messages.en.widget;

function running(over: Partial<CaptureEngineSnapshot> = {}): CaptureEngineSnapshot {
  return {
    captureState: { mic: "active", system: "active" },
    micLevel: 0,
    systemLevel: 0,
    isRunning: true,
    isStarting: false,
    errors: { mic: null, system: null },
    speakingChannels: [],
    session: { sessionId: "s1", engineRunId: "run" },
    micDeviceId: "usb-mic",
    captureDisplayId: null,
    ...over,
  };
}

let inputs: Array<{ kind: string; deviceId: string; label: string }>;
beforeEach(() => {
  inputs = [
    { kind: "audioinput", deviceId: "usb-mic", label: "USB Microphone" },
    { kind: "audioinput", deviceId: "built-in", label: "MacBook Pro Microphone" },
    { kind: "audiooutput", deviceId: "speakers", label: "Speakers" },
  ];
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: async () => inputs,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("MicPicker — switch the microphone mid-session", () => {
  it("lists the audio inputs with the pinned one selected, and switches on a choice", async () => {
    installFakeApi();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    const switchMic = vi.spyOn(captureEngine, "switchMic").mockResolvedValue(true);
    const user = userEvent.setup();
    renderWithProviders(<MicPicker />);

    const select = await screen.findByRole("combobox", { name: t.sourceMic });
    await waitFor(() => expect(select).toHaveValue("usb-mic"));
    expect(screen.queryByRole("option", { name: "Speakers" })).not.toBeInTheDocument();

    await user.selectOptions(select, "built-in");
    expect(switchMic).toHaveBeenCalledWith("built-in");
  });

  it("says so when the chosen microphone could not be opened", async () => {
    installFakeApi();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    vi.spyOn(captureEngine, "switchMic").mockResolvedValue(false);
    const user = userEvent.setup();
    renderWithProviders(<MicPicker />);

    const select = await screen.findByRole("combobox", { name: t.sourceMic });
    await waitFor(() => expect(select).toHaveValue("usb-mic"));
    await user.selectOptions(select, "built-in");
    expect(await screen.findByText(t.sourceSwitchFailed)).toBeInTheDocument();
  });

  it("keeps showing a pinned microphone that left the device list, as disconnected", async () => {
    installFakeApi();
    inputs = inputs.filter((input) => input.deviceId !== "usb-mic");
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    renderWithProviders(<MicPicker />);

    expect(await screen.findByRole("option", { name: t.sourceDisconnected })).toBeInTheDocument();
  });

  it("renders nothing while capture is not running", () => {
    installFakeApi();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running({ isRunning: false }));
    renderWithProviders(<MicPicker />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});

describe("DisplayPicker — switch the call-audio display mid-session", () => {
  const displays = [
    { id: "1", label: "Built-in Retina Display", isPrimary: true, width: 1, height: 1 },
    { id: "2", label: "Display 2 — Dell U2723", isPrimary: false, width: 1, height: 1 },
  ];

  it("switches system audio to the chosen display", async () => {
    installFakeApi({ displays });
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    const switchDisplay = vi.spyOn(captureEngine, "switchDisplay").mockResolvedValue(true);
    const user = userEvent.setup();
    renderWithProviders(<DisplayPicker fallbackLabel="Primary display" />);

    const select = await screen.findByRole("combobox", { name: t.sourceCall });
    await user.selectOptions(select, "2");
    expect(switchDisplay).toHaveBeenCalledWith("2");
  });

  it("shows the plain label with a single display or while capture is stopped", async () => {
    installFakeApi({ displays: [displays[0]!] });
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    renderWithProviders(<DisplayPicker fallbackLabel="Primary display" />);
    expect(await screen.findByText("Primary display")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});

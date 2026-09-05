import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { ShellPage } from "@renderer/features/shell/shell-page";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";

// `SessionControls` reaches the capture engine, which loads the PCM tap
// worklet by URL; there is no worklet scope under jsdom.
vi.mock("@renderer/features/capture/pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

const ASK_PLACEHOLDER = /Ask something grounded/;

/**
 * There is one current session, so every panel must read the same one.
 * Rendering the real `<ShellPage>` composition is the point: `SessionControls`,
 * `LiveThreadPanel` and `CapturePanel` each call `useSession()`, and a
 * per-component copy of that state would leave the capture card live and Ask
 * disabled after Start until something remounted them — spec §8's "cannot stop
 * the session's capture or start a second one" would be false in the one
 * layout the app actually ships.
 */
describe("session state shared across the shell's panels", () => {
  // Start drives the real engine singleton here (spec §9: it outlives the
  // components), so release it rather than relying on unmount.
  afterEach(() => captureEngine.stop());

  it("Start makes the capture card session-managed and enables Ask; Close reverses both", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ShellPage />);

    const startButton = await screen.findByRole("button", { name: "Start session" });
    await waitFor(() => expect(startButton).not.toBeDisabled());
    expect(screen.getByText("Start capture")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeDisabled();

    await user.click(startButton);

    expect(await screen.findByText("Managed by the session")).toBeInTheDocument();
    expect(screen.queryByText("Start capture")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).not.toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Close session" }));

    expect(await screen.findByText("Start capture")).toBeInTheDocument();
    expect(screen.queryByText("Managed by the session")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeDisabled();
  });
});

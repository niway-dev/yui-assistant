import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import type {
  RailPopoverDisplayState,
  RailPopoverMicContent,
  RailPopoverState,
} from "@shared/types";
import { RailPopover } from "./rail-popover";

const t = messages.en.railPopover;

const MIC: RailPopoverMicContent = {
  menu: "mic",
  devices: [
    { id: "usb", label: "Shure MV7 USB" },
    { id: "builtin", label: "MacBook Pro Microphone" },
    { id: "air", label: "AirPods Pro" },
    { id: "plain", label: "Studio Display Microphone" },
  ],
  selectedId: "builtin",
  unavailable: null,
  level: 0.6,
  live: true,
  soundSettings: true,
};

const DISPLAY: RailPopoverDisplayState = {
  menu: "display",
  selectedId: "2",
  side: "right",
  displays: [
    {
      id: "1",
      name: "Studio Display",
      width: 2560,
      height: 1440,
      scaleFactor: 2,
      internal: false,
      hostsRail: false,
    },
    {
      id: "2",
      name: "MacBook Pro",
      width: 1512,
      height: 982,
      scaleFactor: 2,
      internal: true,
      hostsRail: true,
    },
    {
      id: "3",
      name: "LG UltraFine",
      width: 1920,
      height: 1080,
      scaleFactor: 2,
      internal: false,
      hostsRail: false,
    },
  ],
};

async function renderPopover(state: RailPopoverState | null, options = {}) {
  const api = installFakeApi({ railPopoverState: state, ...options });
  renderWithProviders(<RailPopover />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return api;
}

describe("RailPopover — closed", () => {
  it("renders nothing, so the next open can only draw what it is given", async () => {
    await renderPopover(null);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByTestId("rail-popover")).toBeEmptyDOMElement();
  });

  it("draws the state main pushes, and clears it when main sends none", async () => {
    const api = await renderPopover(null);

    act(() => api.emitRailPopoverState(MIC));
    expect(screen.getByRole("listbox", { name: t.micHeader })).toBeInTheDocument();

    act(() => api.emitRailPopoverState(null));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("RailPopover — microphone menu", () => {
  it("shows the header, one radio row per device and the CALL line", async () => {
    await renderPopover(MIC);

    expect(screen.getByText(t.micHeader)).toBeInTheDocument();
    expect(screen.getByText(t.micSubtitle)).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(4);
    expect(screen.getByText(t.callTitle)).toBeInTheDocument();
    expect(screen.getByText(t.callBody)).toBeInTheDocument();
  });

  it("infers a meta line from the device name and leaves it out when it cannot", async () => {
    await renderPopover(MIC);
    const row = (name: string) => screen.getByRole("option", { name: new RegExp(name) });

    expect(within(row("MacBook Pro Microphone")).getByText(t.micMetaBuiltIn)).toBeInTheDocument();
    expect(within(row("AirPods Pro")).getByText(t.micMetaBluetooth)).toBeInTheDocument();
    expect(within(row("Shure MV7 USB")).getAllByText(/USB/)).toHaveLength(2); // name + meta
    expect(row("Studio Display Microphone")).toHaveTextContent(/^Studio Display Microphone$/);
  });

  it("marks the selected device and shows the live level only on it", async () => {
    await renderPopover(MIC);

    const selected = screen.getByRole("option", { name: /MacBook Pro Microphone/ });
    expect(selected).toHaveAttribute("aria-selected", "true");
    expect(within(selected).getByRole("meter", { name: t.micLevel })).toHaveAttribute(
      "aria-valuenow",
      "60",
    );
    expect(screen.getAllByRole("meter")).toHaveLength(1);
    expect(screen.getByRole("option", { name: /AirPods Pro/ })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("does not show a level for a channel that is not live", async () => {
    await renderPopover({ ...MIC, live: false });
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  });

  it("reports the chosen device to main", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(MIC);

    await user.click(screen.getByRole("option", { name: /AirPods Pro/ }));

    expect(api.railPopoverSelections).toEqual([{ menu: "mic", id: "air" }]);
  });

  it("shows a pinned device the OS no longer lists as greyed, unavailable and not selectable", async () => {
    const user = userEvent.setup();
    const api = await renderPopover({ ...MIC, selectedId: "gone", unavailable: { id: "gone" } });

    const gone = screen.getByRole("option", { name: new RegExp(t.micSaved) });
    expect(gone).toHaveAttribute("aria-disabled", "true");
    expect(within(gone).getByText(t.micUnavailable)).toBeInTheDocument();
    await user.click(gone);
    expect(api.railPopoverSelections).toEqual([]);
  });

  it("opens Sound settings through main, and only where it is offered", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(MIC);

    await user.click(screen.getByRole("button", { name: t.soundSettings }));
    expect(api.soundSettingsCalls).toBe(1);

    act(() => api.emitRailPopoverState({ ...MIC, soundSettings: false }));
    expect(screen.queryByRole("button", { name: t.soundSettings })).not.toBeInTheDocument();
  });
});

describe("RailPopover — display menu", () => {
  it("shows the header with the count and a row per display", async () => {
    await renderPopover(DISPLAY);

    expect(screen.getByText(t.displayHeader)).toBeInTheDocument();
    expect(screen.getByText("3 displays")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("names the resolution class, built-in and where Yui is on each row", async () => {
    await renderPopover(DISPLAY);
    const row = (name: string) => screen.getByRole("option", { name: new RegExp(name) });

    expect(row("Studio Display")).toHaveTextContent("5K");
    expect(row("Studio Display")).not.toHaveTextContent(t.displayYuiIsHere);
    expect(row("MacBook Pro")).toHaveTextContent(
      `3K · ${t.displayBuiltIn} · ${t.displayYuiIsHere}`,
    );
    expect(row("LG UltraFine")).toHaveTextContent("4K");
  });

  it("checks the selected display and says where Yui stays", async () => {
    await renderPopover(DISPLAY);

    const selected = screen.getByRole("option", { name: /MacBook Pro/ });
    expect(selected).toHaveAttribute("aria-selected", "true");
    expect(within(selected).getByLabelText(t.displaySelected)).toBeInTheDocument();
    expect(
      screen.getByText("Only changes what Capture sees. Yui stays on MacBook Pro."),
    ).toBeInTheDocument();
  });

  it("draws each thumbnail at its display's aspect ratio, with the rail stripe on the rail's side", async () => {
    await renderPopover(DISPLAY);

    const thumb = (name: string) =>
      screen.getByRole("option", { name: new RegExp(name) }).querySelector<HTMLElement>("[style]")!;
    expect(thumb("Studio Display").style.width).toBe("48px");
    expect(thumb("Studio Display").style.height).toBe("27px");
    expect(thumb("MacBook Pro").style.width).toBe("43px");
    const stripe = screen
      .getByRole("option", { name: /MacBook Pro/ })
      .querySelector<HTMLElement>("[data-side]");
    expect(stripe).toHaveAttribute("data-side", "right");
    expect(
      screen.getByRole("option", { name: /Studio Display/ }).querySelector("[data-side]"),
    ).toBeNull();
  });

  it("reports the chosen display to main", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(DISPLAY);

    await user.click(screen.getByRole("option", { name: /LG UltraFine/ }));

    expect(api.railPopoverSelections).toEqual([{ menu: "display", id: "3" }]);
  });
});

describe("RailPopover — keyboard", () => {
  it("puts focus on the selected option when the list appears", async () => {
    await renderPopover(MIC);
    expect(screen.getByRole("option", { name: /MacBook Pro Microphone/ })).toHaveFocus();
  });

  it("falls back to the first option when none is selected", async () => {
    await renderPopover({ ...MIC, selectedId: null });
    expect(screen.getByRole("option", { name: /Shure MV7 USB/ })).toHaveFocus();
  });

  it("moves between options with the arrow keys, wrapping at both ends", async () => {
    const user = userEvent.setup();
    await renderPopover(MIC);

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: /AirPods Pro/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("option", { name: /Shure MV7 USB/ })).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("option", { name: /Studio Display Microphone/ })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("option", { name: /Shure MV7 USB/ })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("option", { name: /Studio Display Microphone/ })).toHaveFocus();
  });

  it("skips an unavailable device", async () => {
    const user = userEvent.setup();
    await renderPopover({
      ...MIC,
      devices: MIC.devices.slice(0, 1),
      selectedId: "usb",
      unavailable: { id: "gone" },
    });

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: /Shure MV7 USB/ })).toHaveFocus();
  });

  it("chooses the focused option with Enter and with Space", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(MIC);

    await user.keyboard("{ArrowDown}{Enter}");
    await user.keyboard("{ArrowDown} ");

    expect(api.railPopoverSelections).toEqual([
      { menu: "mic", id: "air" },
      { menu: "mic", id: "plain" },
    ]);
  });

  it("asks main to close on Esc, from anywhere in the window", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(MIC);

    await user.keyboard("{Escape}");
    await user.tab();
    await user.keyboard("{Escape}");

    expect(api.railPopoverCloses).toEqual(["escape", "escape"]);
  });

  it("does not ask to close on Esc when nothing is showing", async () => {
    const user = userEvent.setup();
    const api = await renderPopover(null);

    await user.keyboard("{Escape}");

    expect(api.railPopoverCloses).toEqual([]);
  });
});

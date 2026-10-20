import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import {
  ShareVisibilityIndicator,
  type ShareVisibilityVariant,
} from "./share-visibility-indicator";

const share = messages.en.shareVisibility;
const VARIANTS: ShareVisibilityVariant[] = ["bar", "pill", "slim", "line"];

/**
 * ADR-0063: every surface renders this, and it must never leave the state
 * ambiguous — both states always render something, and "hidden" is only
 * claimed when main says the app can hide and does.
 */
describe("ShareVisibilityIndicator", () => {
  it.each(VARIANTS)("%s: renders the hidden state, not nothing", (variant) => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant={variant} />);

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "hidden");
    expect(indicator.textContent).toMatch(new RegExp(share.hiddenShort));
  });

  it.each(VARIANTS)("%s: renders the visible state", (variant) => {
    installFakeApi({ captureVisible: true });
    renderWithProviders(<ShareVisibilityIndicator variant={variant} />, undefined, true);

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "visible");
    expect(indicator.textContent).toMatch(new RegExp(share.visibleShort));
  });

  it("bar: says what each state means in words", () => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant="bar" />);
    expect(screen.getByText(share.hidden)).toBeInTheDocument();
    expect(screen.getByText(share.hiddenDetail)).toBeInTheDocument();
  });

  it("pill: is a toggle that goes through main and shows main's answer", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant="pill" />);

    const toggle = screen.getByRole("button", { name: new RegExp(share.hidden) });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);
    expect(state.captureVisible).toBe(true);
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "visible");
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByTestId("share-visibility"));
    expect(state.captureVisible).toBe(false);
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "hidden");
  });

  it("line: is a status line, never a control (a click would close the menu it sits in)", () => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant="line" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTestId("share-visibility")).toHaveTextContent(share.hidden);
  });

  it("says visible and offers no toggle where this system cannot hide the app", () => {
    installFakeApi({ canHideFromCapture: false });
    renderWithProviders(<ShareVisibilityIndicator variant="bar" />, undefined, {
      visible: true,
      canHide: false,
    });

    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "visible");
    expect(screen.getByText(share.cannotHideDetail)).toBeInTheDocument();
    expect(screen.queryByTestId("share-visibility-toggle")).not.toBeInTheDocument();
  });

  it("a toggle on a system that cannot hide still reads visible, because main says so", async () => {
    const user = userEvent.setup();
    installFakeApi({ canHideFromCapture: false, captureVisible: true });
    renderWithProviders(<ShareVisibilityIndicator variant="pill" />, undefined, {
      visible: true,
      canHide: false,
    });

    // No button at all: the chip is a plain status.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("share-visibility"));
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "visible");
  });
});

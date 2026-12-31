import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import {
  ShareVisibilityIndicator,
  ShareVisibleStrip,
  type ShareVisibilityVariant,
} from "./share-visibility-indicator";

const share = messages.en.shareVisibility;
const VARIANTS: ShareVisibilityVariant[] = [
  "bar",
  "corner",
  "cornerCompact",
  "pill",
  "slim",
  "line",
];

/**
 * ADR-0066: every surface renders this, and it must never leave the state
 * ambiguous — both states always render something, and "hidden" is only
 * claimed when main says the app can hide and does. Status only: the mode
 * changes in Settings alone.
 */
describe("ShareVisibilityIndicator", () => {
  it.each(VARIANTS)("%s: renders the hidden state, not nothing", (variant) => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant={variant} />);

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "hidden");
    expect(indicator.textContent).toMatch(new RegExp(share.hiddenShort));
  });

  it("cornerCompact: keeps the corner placement with the one-word label", () => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant="cornerCompact" />);

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator.textContent).toBe(share.hiddenShort);
    expect(indicator.className).toMatch(/corner/);
  });

  it.each(VARIANTS)("%s: renders the visible state", (variant) => {
    installFakeApi({ captureVisible: true });
    renderWithProviders(<ShareVisibilityIndicator variant={variant} />, undefined, true);

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "visible");
    expect(indicator.textContent).toMatch(new RegExp(share.visibleShort));
  });

  it.each(VARIANTS)("%s: is never a control", (variant) => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant={variant} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("role", "status");
  });

  it("corner: says the full state and points to Settings in its description", () => {
    installFakeApi();
    renderWithProviders(<ShareVisibilityIndicator variant="corner" />);
    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveTextContent(share.hidden);
    expect(indicator.getAttribute("aria-description")).toContain(share.hiddenDetail);
    expect(indicator.getAttribute("aria-description")).toContain(share.changeInSettings);
  });

  it("says visible, with the reason, where this system cannot hide the app", () => {
    installFakeApi({ canHideFromCapture: false });
    renderWithProviders(<ShareVisibilityIndicator variant="corner" />, undefined, {
      visible: true,
      canHide: false,
    });

    const indicator = screen.getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "visible");
    expect(indicator.getAttribute("aria-description")).toContain(share.cannotHideDetail);
  });
});

describe("ShareVisibleStrip", () => {
  it("renders nothing while hidden", () => {
    installFakeApi();
    renderWithProviders(<ShareVisibleStrip surface="rail" />);
    expect(screen.queryByTestId("share-visible-strip")).not.toBeInTheDocument();
  });

  it("says what is exposed while visible, per surface, with no Hide button", () => {
    installFakeApi({ captureVisible: true });
    renderWithProviders(
      <>
        <ShareVisibleStrip surface="rail" />
        <ShareVisibleStrip surface="panel" />
      </>,
      undefined,
      true,
    );
    const [rail, panel] = screen.getAllByTestId("share-visible-strip");
    expect(rail).toHaveTextContent(share.stripRail);
    expect(panel).toHaveTextContent(share.stripPanel);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

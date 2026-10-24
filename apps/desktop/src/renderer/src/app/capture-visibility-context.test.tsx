import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import {
  applyCaptureHiddenAttribute,
  blockDragWhileCaptureHidden,
  CaptureVisibilityProvider,
  useCaptureVisibility,
} from "./capture-visibility-context";

const hasFlag = (root: HTMLElement = document.documentElement): boolean =>
  "captureHidden" in root.dataset;

afterEach(() => {
  delete document.documentElement.dataset.captureHidden;
});

/**
 * Issue #279: while hidden from screen share, `base.css` forces the default
 * cursor under `html[data-capture-hidden]`. The attribute on `<html>` is the
 * only switch, so it must follow the status exactly.
 */
describe("applyCaptureHiddenAttribute", () => {
  it("sets the attribute when hidden and removes it when visible", () => {
    const root = document.createElement("html");

    applyCaptureHiddenAttribute(false, root);
    expect(root.hasAttribute("data-capture-hidden")).toBe(true);

    applyCaptureHiddenAttribute(true, root);
    expect(root.hasAttribute("data-capture-hidden")).toBe(false);
  });

  it("is idempotent", () => {
    const root = document.createElement("html");

    applyCaptureHiddenAttribute(false, root);
    applyCaptureHiddenAttribute(false, root);
    expect(hasFlag(root)).toBe(true);

    applyCaptureHiddenAttribute(true, root);
    applyCaptureHiddenAttribute(true, root);
    expect(hasFlag(root)).toBe(false);
  });

  it("defaults to the document root", () => {
    applyCaptureHiddenAttribute(false);
    expect(hasFlag()).toBe(true);
    applyCaptureHiddenAttribute(true);
    expect(hasFlag()).toBe(false);
  });
});

describe("CaptureVisibilityProvider and the <html> attribute", () => {
  function setup(initial: { visible: boolean; canHide: boolean }) {
    installFakeApi({ captureVisible: initial.visible, canHideFromCapture: initial.canHide });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <CaptureVisibilityProvider initialStatus={initial}>{children}</CaptureVisibilityProvider>
    );
    return renderHook(() => useCaptureVisibility(), { wrapper });
  }

  it("marks <html> when it mounts hidden", () => {
    setup({ visible: false, canHide: true });
    expect(hasFlag()).toBe(true);
  });

  it("leaves <html> unmarked when it mounts visible", () => {
    setup({ visible: true, canHide: true });
    expect(hasFlag()).toBe(false);
  });

  it("never marks <html> on a build that cannot hide, which always reads visible", () => {
    setup({ visible: true, canHide: false });
    expect(hasFlag()).toBe(false);
  });

  it("follows the status main reports: visible removes it, hidden sets it again", async () => {
    const { result } = setup({ visible: false, canHide: true });
    expect(hasFlag()).toBe(true);

    await act(async () => result.current.setCaptureVisible(true));
    expect(result.current.captureVisible).toBe(true);
    expect(hasFlag()).toBe(false);

    await act(async () => result.current.setCaptureVisible(false));
    expect(result.current.captureVisible).toBe(false);
    expect(hasFlag()).toBe(true);
  });

  it("sets the attribute as soon as main's status arrives, before React renders", () => {
    setup({ visible: true, canHide: true });
    expect(hasFlag()).toBe(false);

    // Called outside `act` on purpose: the listener runs synchronously, React
    // has not rendered, and a passive effect has not run yet. Issue #279: the
    // cursor must be default from the moment the window becomes hidden.
    void window.api.overlay.setCaptureVisible(false);
    expect(hasFlag()).toBe(true);
  });
});

describe("blockDragWhileCaptureHidden", () => {
  const dragStart = (): boolean => {
    const event = new Event("dragstart", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("cancels a drag while hidden and lets it through while visible", () => {
    const remove = blockDragWhileCaptureHidden();
    try {
      applyCaptureHiddenAttribute(false);
      expect(dragStart()).toBe(true);
      applyCaptureHiddenAttribute(true);
      expect(dragStart()).toBe(false);
    } finally {
      remove();
    }
  });

  it("stops cancelling once removed", () => {
    blockDragWhileCaptureHidden()();
    applyCaptureHiddenAttribute(false);
    expect(dragStart()).toBe(false);
  });
});

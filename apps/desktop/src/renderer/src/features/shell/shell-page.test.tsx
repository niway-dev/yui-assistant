import { act } from "react";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ShellPage } from "./shell-page";

describe("ShellPage", () => {
  beforeEach(() => {
    installFakeApi({ version: "9.9.9" });
  });

  it("renders the placeholder and the app version read through the typed IPC bridge", async () => {
    renderWithProviders(<ShellPage />);

    await waitFor(() => expect(screen.getByText(/9\.9\.9/)).toBeInTheDocument());
  });

  // CapturePanel's permission/system-audio-strategy fetch and LiveThreadPanel's
  // thread.getEvents() fetch (Phase 7) both resolve to state no assertion
  // above depends on — flushed here, once, so their resolution after this
  // test ends doesn't trip React's "update not wrapped in act()" warning.
  // Mirrors app.test.tsx's own identical comment/pattern for the same reason.
  afterEach(async () => {
    await act(async () => {});
  });
});

import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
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
});

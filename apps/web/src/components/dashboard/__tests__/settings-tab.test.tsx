import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { updateUser: (a: unknown) => updateUser(a) },
}));

import { SettingsTab } from "../settings-tab";

const USER = { id: "u1", email: "user@example.com", name: "Alex Doe" };

function renderTab(onSignOut = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsTab user={USER as never} onSignOut={onSignOut} />
    </QueryClientProvider>,
  );
  return onSignOut;
}

beforeEach(() => updateUser.mockReset().mockResolvedValue({ data: {}, error: null }));

describe("SettingsTab", () => {
  it("shows the email read-only and says account deletion is by email", () => {
    renderTab();
    expect(screen.getByLabelText("Email")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Email")).toHaveValue("user@example.com");
    expect(screen.getByText(/deletion is by email for now/i)).toBeInTheDocument();
  });

  it("keeps Save disabled until the name changes", () => {
    renderTab();
    const save = screen.getByRole("button", { name: "Save name" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Alex D." } });
    expect(save).toBeEnabled();
  });

  it("saves the name through authClient.updateUser", async () => {
    renderTab();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  Alex D.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));

    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ name: "Alex D." }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("shows the server error when saving fails", async () => {
    updateUser.mockResolvedValue({ data: null, error: { message: "Name too long" } });
    renderTab();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Name too long");
  });

  it("signs out of this browser", () => {
    const onSignOut = renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Sign out of this browser" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});

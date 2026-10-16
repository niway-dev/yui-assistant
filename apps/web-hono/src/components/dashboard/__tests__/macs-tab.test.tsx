import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Device } from "@/lib/account";
import { MacsTab } from "../macs-tab";
import { DEVICES, NOW } from "./fixtures";

const revoke = vi.fn();
let devices: { isPending: boolean; isError: boolean; data: Device[] | undefined };

vi.mock("@/lib/account", () => ({
  useDevices: () => ({ ...devices, refetch: vi.fn() }),
  useRevokeDevice: () => ({ mutate: revoke, isError: false }),
}));

beforeEach(() => {
  revoke.mockClear();
  devices = { isPending: false, isError: false, data: DEVICES };
});

const seats = { used: 2, included: 2 };

describe("Macs tab", () => {
  it("lists each Mac with its status and the seat count", () => {
    render(<MacsTab seats={seats} now={NOW} />);

    expect(screen.getByText(/2 of 2 activations used/)).toBeInTheDocument();
    expect(screen.getByText("Active")).toHaveClass("yd-pill");
    expect(screen.getByText("Offline · 3 days left")).toBeInTheDocument();
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(
      screen.getByText(/macOS 26\.1 · Yui 1\.4\.2 · last check 2 min ago/),
    ).toBeInTheDocument();
    expect(screen.getByText(/last check 11 days ago/)).toBeInTheDocument();
  });

  it("signs a Mac out by revoking that device", () => {
    render(<MacsTab seats={seats} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out Studio (office)" }));
    expect(revoke).toHaveBeenCalledWith({ id: "d2" });
  });

  it("shows the add-a-seat row as coming soon, not as an action", () => {
    render(<MacsTab seats={seats} now={NOW} />);

    const row = screen.getByText("Add a seat · $4 / month").parentElement!;
    expect(within(row).getByText("Coming soon")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add a seat/i })).toBeNull();
    expect(screen.getByText("Activating a new Mac")).toBeInTheDocument();
  });

  it("shows an empty state when no Mac is activated", () => {
    devices = { isPending: false, isError: false, data: [] };
    render(<MacsTab seats={{ used: 0, included: 2 }} now={NOW} />);

    expect(screen.getByText(/No Macs activated yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Sign out/ })).toBeNull();
  });
});

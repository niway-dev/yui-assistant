import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SyncConflictDto, SyncStatusDto } from "@shared/types";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { CloudSyncSettings } from "./cloud-sync-settings";

const OFF: SyncStatusDto = {
  available: true,
  enabled: false,
  bound: true,
  syncing: false,
  lastSyncedAt: null,
  lastError: null,
  cursor: 0,
  conflicts: [],
  excludedProfiles: [],
};

const CONFLICT: SyncConflictDto = {
  id: "conflict-1",
  docId: "note:interview:cv.md",
  kind: "note",
  path: "profiles/interview/context/cv.md",
  conflictFile: "conflict-cv.md",
  createdAt: 1_700_000_000_000,
  remoteContentHash: "remote-hash",
  remoteDeleted: false,
  localPreview: "my local CV",
  remotePreview: "the other Mac CV",
};

describe("CloudSyncSettings", () => {
  it("is off by default and states confidential profiles and API keys stay local", async () => {
    installFakeApi({ syncStatus: OFF });
    renderWithProviders(<CloudSyncSettings />);

    const root = await screen.findByTestId("cloud-sync-settings");
    const toggle = within(root).getByRole("switch", { name: "Cloud Sync" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(within(root).getByText("Off. Your files stay on this Mac.")).toBeInTheDocument();
    expect(
      within(root).getByText(/Confidential profiles and API keys never leave this Mac\./),
    ).toBeInTheDocument();
    expect(within(root).getByText(/not end-to-end encrypted\./)).toBeInTheDocument();
  });

  it("turns sync on only when the switch is clicked and shows last-synced time", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ syncStatus: { ...OFF, lastSyncedAt: 1_700_000_000_000 } });
    renderWithProviders(<CloudSyncSettings />);

    const root = await screen.findByTestId("cloud-sync-settings");
    await user.click(within(root).getByRole("switch", { name: "Cloud Sync" }));
    expect(state.syncCalls).toEqual(["setEnabled:true"]);
    expect(within(root).getByRole("switch", { name: "Cloud Sync" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    act(() => state.emitSyncChanged({ enabled: true, lastSyncedAt: 1_700_000_000_000 }));
    expect(within(root).getByTestId("cloud-sync-status")).toHaveTextContent(/Last synced/);

    await user.click(within(root).getByRole("button", { name: "Sync now" }));
    expect(state.syncCalls).toContain("syncNow");
  });

  it("disables the switch and explains that sign-in is needed when unavailable", async () => {
    installFakeApi({
      syncStatus: { ...OFF, available: false, bound: false },
    });
    renderWithProviders(<CloudSyncSettings />);

    const root = await screen.findByTestId("cloud-sync-settings");
    expect(within(root).getByRole("switch", { name: "Cloud Sync" })).toBeDisabled();
    expect(within(root).getByText("Sign in to use Cloud Sync.")).toBeInTheDocument();
  });

  it("shows conflicts and resolves by keeping this Mac or using remote", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      syncStatus: { ...OFF, enabled: true, conflicts: [CONFLICT] },
    });
    renderWithProviders(<CloudSyncSettings />);

    const card = await screen.findByTestId("cloud-sync-conflicts");
    expect(within(card).getByText("profiles/interview/context/cv.md")).toBeInTheDocument();
    expect(within(card).getByText("my local CV")).toBeInTheDocument();
    expect(within(card).getByText("the other Mac CV")).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Keep this Mac" }));
    expect(state.syncCalls).toEqual(["resolveConflict:conflict-1:local"]);
  });

  it("offers Use remote as the other conflict choice", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      syncStatus: { ...OFF, enabled: true, conflicts: [CONFLICT] },
    });
    renderWithProviders(<CloudSyncSettings />);
    const card = await screen.findByTestId("cloud-sync-conflicts");
    await user.click(within(card).getByRole("button", { name: "Use remote" }));
    expect(state.syncCalls).toEqual(["resolveConflict:conflict-1:remote"]);
  });

  it("deletes remote data only after a separate confirmation", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ syncStatus: { ...OFF, enabled: true } });
    renderWithProviders(<CloudSyncSettings />);

    await user.click(await screen.findByRole("button", { name: "Delete synced data on server" }));
    expect(state.syncCalls).toEqual([]);
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete remote data" }));
    expect(state.syncCalls).toEqual(["deleteRemote"]);
  });

  it("follows sync:changed broadcasts", async () => {
    const state = installFakeApi({ syncStatus: OFF });
    renderWithProviders(<CloudSyncSettings />);
    const root = await screen.findByTestId("cloud-sync-settings");
    act(() => state.emitSyncChanged({ enabled: true, lastSyncedAt: 1_700_000_000_000 }));
    expect(within(root).getByRole("switch", { name: "Cloud Sync" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

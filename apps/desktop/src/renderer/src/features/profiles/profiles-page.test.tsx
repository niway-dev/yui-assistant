import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@renderer/test/render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ProfilesPage } from "./profiles-page";

describe("ProfilesPage", () => {
  it("shows an empty state, then creates a profile through the form", async () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage />);

    await screen.findByText("No profiles yet.");

    fireEvent.change(screen.getByPlaceholderText("New profile name"), {
      target: { value: "Client Kickoff" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));

    expect(await screen.findByText("Client Kickoff")).toBeInTheDocument();
    // Selecting after creation happens automatically — the editor loads.
    expect(await screen.findByDisplayValue("Client Kickoff")).toBeInTheDocument();
  });

  it("lists an existing profile and opens its editor with real values on selection", async () => {
    installFakeApi({
      profiles: [{ name: "Interview", model: "gpt-5", instructions: "Be concise." }],
    });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));

    expect(await screen.findByDisplayValue("Interview")).toBeInTheDocument();
    expect(screen.getByDisplayValue("gpt-5")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Be concise.")).toBeInTheDocument();
    expect(screen.getByText("interview")).toBeInTheDocument(); // the immutable slug, shown not editable
  });

  it("editing the name field autosaves as one document write (D30: not four independent ones)", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    const nameInput = await screen.findByDisplayValue("Interview");

    fireEvent.change(nameInput, { target: { value: "Interview (Q4)" } });
    fireEvent.blur(nameInput);

    await screen.findByText(/^Saved /);
    expect(state.updateDocumentCalls).toBe(1);
    expect(state.profiles["interview"]?.document.name).toBe("Interview (Q4)");
  });

  it("a revision conflict surfaces the on-disk value and Reload adopts it without silently overwriting the draft", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    const nameInput = await screen.findByDisplayValue("Interview");

    // Someone else changes the profile out from under the open editor.
    const record = state.profiles["interview"]!;
    record.document = { ...record.document, name: "Changed elsewhere", revision: "external-rev" };

    fireEvent.change(nameInput, { target: { value: "My local draft" } });
    fireEvent.blur(nameInput);

    await screen.findByText(/changed outside the app/i);
    // The local draft is still visible — never silently replaced.
    expect(screen.getByDisplayValue("My local draft")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reload from disk" }));

    expect(await screen.findByDisplayValue("Changed elsewhere")).toBeInTheDocument();
  });

  it("deleting a profile requires confirmation, and Cancel leaves it untouched", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");

    fireEvent.click(screen.getByRole("button", { name: "Delete profile" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByDisplayValue("Interview")).toBeInTheDocument(); // editor still open, profile still there
  });

  it("confirming deletion removes the profile from the list and closes the editor", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");

    fireEvent.click(screen.getByRole("button", { name: "Delete profile" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete profile" }));

    await waitFor(() => expect(screen.queryByDisplayValue("Interview")).not.toBeInTheDocument());
    await screen.findByText("No profiles yet.");
  });

  it("adds a note and then deletes it, both behind their own controls", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");

    fireEvent.change(screen.getByPlaceholderText("New note filename (e.g. cv.md)"), {
      target: { value: "cv" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));

    const noteTextarea = await screen.findByLabelText("cv.md"); // ".md" appended automatically
    expect(noteTextarea).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete note" }));

    await waitFor(() => expect(screen.queryByLabelText("cv.md")).not.toBeInTheDocument());
  });
});

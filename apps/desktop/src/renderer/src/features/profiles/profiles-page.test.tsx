import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { renderWithProviders } from "@renderer/test/render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ProfilesPage } from "./profiles-page";

describe("ProfilesPage", () => {
  it("shows an empty state, then creates a profile through the form", async () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage />);

    await screen.findByText("No profiles yet");
    fireEvent.click(screen.getByRole("button", { name: "Create profile" }));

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

  it("opens the first profile by itself, and says where each one's answers run", async () => {
    installFakeApi({
      profiles: [{ name: "Interview", confidential: true }, { name: "Weekly" }],
    });
    renderWithProviders(<ProfilesPage />);

    const list = await screen.findByRole("navigation", { name: "Profiles" });
    const interview = await within(list).findByRole("button", {
      name: /^Interview.*Confidential · answers on this Mac/,
    });
    // The row renders as soon as the list loads; the selection lands one
    // effect later, which under load is a separate tick.
    await waitFor(() => expect(interview).toHaveAttribute("aria-current", "true"));
    expect(
      within(list).getByRole("button", { name: /^Weekly.*Uses your defaults/ }),
    ).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Interview")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Confidential/ })).toBeChecked();
  });

  it("'New' in the list pane opens the create form", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    expect(screen.queryByPlaceholderText("New profile name")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "New" }));
    expect(screen.getByPlaceholderText("New profile name")).toHaveFocus();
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

  it("flags a model override that names neither a Gemini nor a local catalog model, but not a real catalog id or a Gemini-looking one", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    const modelInput = await screen.findByPlaceholderText("Use the app default");
    const note =
      "This doesn't match a local reasoning model id — fine if it names a Gemini model, but check for a typo if you meant local reasoning.";

    // A typo'd local id — not on the catalog, and does not look like a
    // Gemini id — is flagged, and tied to the field (N2, task-5-rereview.md):
    // a screen-reader user typing the typo must actually be told about it.
    fireEvent.change(modelInput, {
      target: { value: "llama-3.1-8b-instrukt" },
    });
    const noteEl = await screen.findByText(note);
    expect(noteEl).toBeInTheDocument();
    expect(noteEl.tagName).toBe("P");
    expect(noteEl.closest("label")).toBeNull(); // not nested inside the <label> — invalid content model
    expect(modelInput.getAttribute("aria-describedby")).toBe(noteEl.id);

    // An ordinary Gemini id is never flagged — D12's field is legitimately
    // shared across both reasoning modes.
    fireEvent.change(modelInput, { target: { value: "gemini-2.5-pro" } });
    await waitFor(() => expect(screen.queryByText(note)).not.toBeInTheDocument());
    expect(modelInput.getAttribute("aria-describedby")).toBeNull();

    // A real local catalog id is never flagged either.
    fireEvent.change(modelInput, {
      target: { value: "llama-3.1-8b-instruct" },
    });
    await waitFor(() => expect(screen.queryByText(note)).not.toBeInTheDocument());

    fireEvent.blur(modelInput);
    await screen.findByText(/^Saved /);
    expect(state.profiles["interview"]?.document.model).toBe("llama-3.1-8b-instruct");
  });

  it("a revision conflict surfaces the on-disk value and Reload adopts it without silently overwriting the draft", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    const nameInput = await screen.findByDisplayValue("Interview");

    // Someone else changes the profile out from under the open editor.
    const record = state.profiles["interview"]!;
    record.document = {
      ...record.document,
      name: "Changed elsewhere",
      revision: "external-rev",
    };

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
    await screen.findByText("No profiles yet");
  });

  it("adds a note and then deletes it, both behind their own controls", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");

    fireEvent.click(screen.getByRole("button", { name: "Add Markdown file" }));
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

describe("ProfilesPage checklist template", () => {
  it("edits the checklist as rows: add with Enter, reorder, remove — one text underneath", async () => {
    const state = installFakeApi({
      profiles: [{ name: "Interview", checklistText: "- First\n- Second" }],
    });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    const first = await screen.findByLabelText("Checklist item 1");
    expect(first).toHaveValue("First");
    expect(screen.getByLabelText("Checklist item 2")).toHaveValue("Second");

    const add = screen.getByLabelText("Add item and press Enter");
    fireEvent.change(add, { target: { value: "Third" } });
    fireEvent.keyDown(add, { key: "Enter" });
    expect(await screen.findByLabelText("Checklist item 3")).toHaveValue("Third");

    fireEvent.click(screen.getAllByRole("button", { name: "Move up" })[1]!);
    expect(screen.getByLabelText("Checklist item 1")).toHaveValue("Second");

    fireEvent.click(screen.getAllByRole("button", { name: "Remove item" })[0]!);
    await waitFor(() =>
      expect(screen.queryByLabelText("Checklist item 3")).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(state.profiles["interview"]?.checklistText).toBe("- First\n- Third"),
    );
  });
});

describe("ProfilesPage note failures", () => {
  it("shows the error instead of an unhandled rejection when adding a note throws", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    const api = window.api.profiles;
    vi.spyOn(api, "updateNote").mockRejectedValue(
      new Error("profiles: expected a valid note filename"),
    );
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");
    fireEvent.click(screen.getByRole("button", { name: "Add Markdown file" }));
    fireEvent.change(screen.getByPlaceholderText("New note filename (e.g. cv.md)"), {
      target: { value: "bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));

    expect(await screen.findByText(/expected a valid note filename/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add note" })).not.toBeDisabled();
  });

  it("adds a note with spaces and capitals and keeps editing it", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByText("Interview"));
    await screen.findByDisplayValue("Interview");
    fireEvent.click(screen.getByRole("button", { name: "Add Markdown file" }));
    fireEvent.change(screen.getByPlaceholderText("New note filename (e.g. cv.md)"), {
      target: { value: "My Notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));

    const textarea = await screen.findByLabelText("My Notes.md");
    fireEvent.change(textarea, { target: { value: "hello" } });
    fireEvent.blur(textarea);
    expect(await screen.findByText(/^Saved \d/)).toBeInTheDocument();
  });
});

describe("ProfilesPage empty state", () => {
  it("offers Create profile and a way back to a quick call instead of an empty list", async () => {
    installFakeApi({});
    const onOpenHome = vi.fn();
    renderWithProviders(<ProfilesPage onOpenHome={onOpenHome} />);

    expect(await screen.findByText("No profiles yet")).toBeInTheDocument();
    expect(screen.getByText(messages.en.profiles.emptyBody)).toBeInTheDocument();
    // The list page's own form is not drawn until the person asks to create.
    expect(screen.queryByPlaceholderText("New profile name")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start a quick call instead" }));
    expect(onOpenHome).toHaveBeenCalledTimes(1);
  });

  it("Create profile reveals the name field, focused", async () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Create profile" }));

    expect(screen.getByPlaceholderText("New profile name")).toHaveFocus();
  });

  it("opens straight on the create form when Home sent the person here to create", async () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage startCreating />);

    expect(await screen.findByPlaceholderText("New profile name")).toBeInTheDocument();
    expect(screen.queryByText("No profiles yet")).not.toBeInTheDocument();
  });

  it("does not show the empty state while the first list is still loading", () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage />);

    expect(screen.queryByText("No profiles yet")).not.toBeInTheDocument();
  });
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatSessionDate } from "@renderer/features/home/session-meta";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ProfileEditor, type ProfileEditorProps } from "./profile-editor";

function renderEditor(overrides: Partial<ProfileEditorProps> = {}) {
  const props: ProfileEditorProps = {
    slug: "interview",
    usage: null,
    onDeleted: vi.fn(),
    onDuplicated: vi.fn(),
    onStartCall: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<ProfileEditor {...props} />);
  return props;
}

function renderEditorWithUnmount() {
  return renderWithProviders(
    <ProfileEditor
      slug="interview"
      usage={null}
      onDeleted={vi.fn()}
      onDuplicated={vi.fn()}
      onStartCall={vi.fn()}
    />,
  );
}

const nameInput = () => screen.findByRole("textbox", { name: "Name" });

describe("ProfileEditor header", () => {
  it("editing the name autosaves as one document write", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Interview (Q4)" } });
    fireEvent.blur(input);

    await waitFor(() => expect(state.profiles["interview"]?.document.name).toBe("Interview (Q4)"));
    expect(state.updateDocumentCalls).toBe(1);
  });

  it("never writes an empty name, and the footer says why", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.blur(input);

    expect(await screen.findByText("Give the profile a name to save it.")).toBeInTheDocument();
    expect(screen.getByText("Unsaved")).toBeInTheDocument();
    expect(state.updateDocumentCalls).toBe(0);
    expect(input).toHaveValue("  "); // the draft is kept
  });

  it("opens the icon picker and saves the chosen icon", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview", icon: "briefcase" }] });
    renderEditor();

    await nameInput();
    expect(screen.queryByRole("group", { name: "Icon" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Icon" }));
    const picker = screen.getByRole("group", { name: "Icon" });
    expect(within(picker).getByRole("button", { name: "Work" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(within(picker).getByRole("button", { name: "Study" }));

    await waitFor(() => expect(state.updateDocumentCalls).toBe(1), { timeout: 3000 });
    expect(state.profiles["interview"]?.document.icon).toBe("graduation-cap");
  });

  it("shows Saved, then Saving while a write is in flight, then Saved", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    const api = window.api.profiles;
    const original = api.updateDocument;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(api, "updateDocument").mockImplementation(async (input) => {
      await gate;
      return original(input);
    });
    renderEditor();

    const input = await nameInput();
    expect(screen.getByText("Saved")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Interview 2" } });
    fireEvent.blur(input);
    expect(await screen.findByText("Saving…")).toBeInTheDocument();

    release();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("shows Save failed when the write is refused", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    vi.spyOn(window.api.profiles, "updateDocument").mockResolvedValue({
      ok: false,
      error: { kind: "invalid", message: "disk is full" },
    });
    renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Interview 2" } });
    fireEvent.blur(input);

    expect(await screen.findByText("Save failed")).toBeInTheDocument();
  });

  it("a revision conflict shows Changed on disk, the banner, and Reload adopts the file", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    const input = await nameInput();
    const record = state.profiles["interview"]!;
    record.document = { ...record.document, name: "Changed elsewhere", revision: "external-rev" };

    fireEvent.change(input, { target: { value: "My local draft" } });
    fireEvent.blur(input);

    expect(await screen.findByText("Changed on disk")).toBeInTheDocument();
    expect(await screen.findByText(/changed outside the app/i)).toBeInTheDocument();
    expect(input).toHaveValue("My local draft");

    fireEvent.click(screen.getByRole("button", { name: "Reload from disk" }));
    await waitFor(() => expect(input).toHaveValue("Changed elsewhere"));
  });
});

describe("ProfileEditor autosave", () => {
  it("shows Unsaved while an edit is pending, then Saved", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Interview 2" } });
    expect(screen.getByText("Unsaved")).toBeInTheDocument();
    expect(await screen.findByText("Saved", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("saves a pending edit when the editor unmounts", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    const { unmount } = renderEditorWithUnmount();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Switched away" } });
    unmount();

    await waitFor(() => expect(state.profiles["interview"]?.document.name).toBe("Switched away"));
  });

  it("calls onSaved after a document save", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    const props = renderEditor({ onSaved: vi.fn() });

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.blur(input);

    await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
  });

  it("a conflict with no on-disk value still offers Reload and Copy my draft", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    vi.spyOn(window.api.profiles, "updateDocument").mockResolvedValue({
      ok: false,
      error: { kind: "revision-conflict", message: "gone" },
    });
    renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Mine" } });
    fireEvent.blur(input);

    expect(await screen.findByRole("button", { name: "Reload from disk" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy my draft" })).toBeInTheDocument();
  });
});

describe("ProfileEditor body", () => {
  it("binds the instructions and counts their characters", async () => {
    const state = installFakeApi({
      profiles: [{ name: "Interview", instructions: "Be concise." }],
    });
    renderEditor();

    const textarea = await screen.findByPlaceholderText(
      "Purpose, priorities, approach, what to avoid.",
    );
    expect(textarea).toHaveValue("Be concise.");
    expect(screen.getByText("11 chars")).toBeInTheDocument();
    expect(screen.getByText("Sent with every answer in this profile.")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "Be brief." } });
    expect(screen.getByText("9 chars")).toBeInTheDocument();
    fireEvent.blur(textarea);

    await waitFor(() =>
      expect(state.profiles["interview"]?.document.instructions).toBe("Be brief."),
    );
    expect(state.updateDocumentCalls).toBe(1);
  });

  it("describes the usage under the header", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    const at = new Date(2026, 8, 5, 10, 0).getTime();
    renderEditor({ usage: { calls: 3, lastAt: at } });

    expect(
      await screen.findByText(`Used in 3 calls · last ${formatSessionDate("en", at)}`),
    ).toBeInTheDocument();
  });

  it("says when the profile was never used", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor({ usage: { calls: 0, lastAt: null } });

    expect(await screen.findByText("Not used yet")).toBeInTheDocument();
    expect(
      screen.getByText("Changes save as you type and apply to new sessions."),
    ).toBeInTheDocument();
  });
});

describe("ProfileEditor menu", () => {
  const openMenu = async () => {
    await nameInput();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    return screen.getByRole("menu");
  };

  it("opens, lists its three items, and closes on Escape", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    const menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Duplicate", "Start a call with this profile", "Delete profile"]);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("closes on an outside click", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();

    await openMenu();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("Start a call hands the slug to onStartCall", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    const props = renderEditor();

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Start a call with this profile" }));

    expect(props.onStartCall).toHaveBeenCalledWith("interview");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("Duplicate creates '<name> copy' with the same instructions, checklist and notes", async () => {
    const state = installFakeApi({
      profiles: [
        {
          name: "Interview",
          confidential: true,
          icon: "briefcase",
          instructions: "Be concise.",
          checklistText: "- Ask about budget\n",
          notes: [{ filename: "cv.md", content: "My CV" }],
        },
      ],
    });
    const props = renderEditor();

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Duplicate" }));

    await waitFor(() => expect(props.onDuplicated).toHaveBeenCalledWith("interview-copy"));
    const copy = state.profiles["interview-copy"]!;
    expect(copy.document.name).toBe("Interview copy");
    expect(copy.document.instructions).toBe("Be concise.");
    expect(copy.document.confidential).toBe(true);
    expect(copy.document.icon).toBe("briefcase");
    expect(copy.checklistText).toBe("- Ask about budget\n");
    expect(copy.notes.map((note) => [note.filename, note.content])).toEqual([["cv.md", "My CV"]]);
  });

  it("a second Duplicate retries with 'copy 2' when '<name> copy' is taken", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }, { name: "Interview copy" }] });
    const props = renderEditor();

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Duplicate" }));

    await waitFor(() => expect(props.onDuplicated).toHaveBeenCalledWith("interview-copy-2"));
    expect(state.profiles["interview-copy-2"]?.document.name).toBe("Interview copy 2");
  });

  it("Duplicate with a blank name uses 'copy'", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    const props = renderEditor();

    const input = await nameInput();
    fireEvent.change(input, { target: { value: "   " } });
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Duplicate" }));

    await waitFor(() => expect(props.onDuplicated).toHaveBeenCalledWith("copy"));
    expect(state.profiles["copy"]?.document.name).toBe("copy");
  });

  it("Duplicate still hands over the copy when a note write fails, and shows the error", async () => {
    installFakeApi({
      profiles: [{ name: "Interview", notes: [{ filename: "cv.md", content: "My CV" }] }],
    });
    vi.spyOn(window.api.profiles, "updateNote").mockResolvedValue({
      ok: false,
      error: { kind: "invalid", message: "disk full" },
    });
    const props = renderEditor();

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Duplicate" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(props.onDuplicated).toHaveBeenCalledWith("interview-copy");
  });

  it("Delete asks first: Cancel keeps the profile, confirming calls onDeleted", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    const props = renderEditor();

    let menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Delete profile" }));
    let dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(props.onDeleted).not.toHaveBeenCalled();
    expect(state.profiles["interview"]).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    menu = screen.getByRole("menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Delete profile" }));
    dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete profile" }));

    await waitFor(() => expect(props.onDeleted).toHaveBeenCalledTimes(1));
    expect(state.profiles["interview"]).toBeUndefined();
  });
});

describe("ProfileEditor audio saving (ADR-0081)", () => {
  it("shows 'Use default' for a profile that never chose, and saves Never as one document write", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderEditor();
    await nameInput();

    const group = await screen.findByRole("radiogroup", { name: "Save audio" });
    expect(within(group).getByRole("radio", { name: "Use default" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(within(group).getByRole("radio", { name: "Never" }));

    await waitFor(() => expect(state.profiles["interview"]?.document.audioSaving).toBe("never"));
    expect(within(group).getByRole("radio", { name: "Never" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

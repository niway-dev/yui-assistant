import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ProfileNoteDto } from "@shared/types";
import { renderWithProviders } from "@renderer/test/render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ReferenceMaterial } from "./reference-material";

async function setup(
  notes: { filename: string; content: string }[],
  onChange?: (n: ProfileNoteDto[]) => void,
) {
  installFakeApi({ profiles: [{ name: "Interview", notes }] });
  const loaded = await window.api.profiles.get("interview");
  function Harness() {
    const [state, setState] = useState<ProfileNoteDto[]>(loaded!.notes);
    return (
      <ReferenceMaterial
        slug="interview"
        notes={state}
        onNotesChange={(n) => {
          setState(n);
          onChange?.(n);
        }}
      />
    );
  }
  renderWithProviders(<Harness />);
}

const storedNotes = async () => (await window.api.profiles.get("interview"))!.notes;
const filenameField = () => screen.getByPlaceholderText("Filename, e.g. cv.md");

describe("ReferenceMaterial", () => {
  it("says Yui reads these to answer, so they are not mistaken for scripts", async () => {
    await setup([]);
    expect(screen.getByTestId("refs-hint")).toHaveTextContent(
      "Yui reads these to answer your questions.",
    );
  });

  it("lists notes with their size", async () => {
    await setup([
      { filename: "cv.md", content: "x".repeat(812) },
      { filename: "big.md", content: "y".repeat(4096) },
    ]);
    expect(screen.getByText("cv.md")).toBeInTheDocument();
    expect(screen.getByText("812 B")).toBeInTheDocument();
    expect(screen.getByText("4 KB")).toBeInTheDocument();
  });

  it("Edit expands an editor whose change autosaves", async () => {
    await setup([{ filename: "cv.md", content: "old" }]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByRole("textbox", { name: "cv.md" });
    fireEvent.change(textarea, { target: { value: "new text" } });
    fireEvent.blur(textarea);
    await waitFor(async () => expect((await storedNotes())[0]?.content).toBe("new text"));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("textbox", { name: "cv.md" })).toBeNull();
  });

  it("asks before deleting, deletes on confirm and leaves it on cancel", async () => {
    const onChange = vi.fn();
    await setup([{ filename: "cv.md", content: "a" }], onChange);
    fireEvent.click(screen.getByRole("button", { name: /Delete note/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("cv.md")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Delete note/ }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(dialog.querySelector("button:last-child") as HTMLElement);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([]));
    expect(await storedNotes()).toEqual([]);
  });

  it("adds cv.md from 'cv' and opens it for editing", async () => {
    const onChange = vi.fn();
    await setup([], onChange);
    fireEvent.click(screen.getByRole("button", { name: /Drop a \.md/ }));
    fireEvent.change(filenameField(), { target: { value: "cv" } });
    fireEvent.submit(filenameField().closest("form")!);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0]![0][0].filename).toBe("cv.md");
    expect(await screen.findByRole("textbox", { name: "cv.md" })).toBeInTheDocument();
  });

  it("shows a thrown filename error as text", async () => {
    await setup([]);
    vi.spyOn(window.api.profiles, "updateNote").mockRejectedValue(new Error("bad filename"));
    fireEvent.click(screen.getByRole("button", { name: /Drop a \.md/ }));
    fireEvent.change(filenameField(), { target: { value: "a/b" } });
    fireEvent.submit(filenameField().closest("form")!);
    expect(await screen.findByText("bad filename")).toBeInTheDocument();
  });

  it("creates a note from a dropped .md file", async () => {
    const onChange = vi.fn();
    await setup([], onChange);
    const file = new File(["hello"], "notes.md", { type: "text/markdown" });
    fireEvent.drop(screen.getByTestId("refs-list"), { dataTransfer: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0]![0][0]).toMatchObject({ filename: "notes.md", content: "hello" });
  });

  it("rejects a dropped non-Markdown file", async () => {
    const onChange = vi.fn();
    await setup([], onChange);
    const file = new File(["x"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(screen.getByTestId("refs-list"), { dataTransfer: { files: [file] } });
    expect(await screen.findByText("Only .md files can be added.")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
  it("keeps the edited content and revision after Done and Edit again", async () => {
    const onChange = vi.fn();
    await setup([{ filename: "cv.md", content: "old" }], onChange);
    const before = (await storedNotes())[0]!.revision;
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByRole("textbox", { name: "cv.md" });
    fireEvent.change(textarea, { target: { value: "x".repeat(900) } });
    fireEvent.blur(textarea);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = onChange.mock.calls.at(-1)![0][0] as ProfileNoteDto;
    expect(saved.revision).not.toBe(before);
    expect(saved.content).toBe("x".repeat(900));
    expect(screen.getByText("900 B")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("textbox", { name: "cv.md" })).toHaveValue("x".repeat(900));

    // A second save uses the new revision, so there is no false conflict.
    const again = screen.getByRole("textbox", { name: "cv.md" });
    fireEvent.change(again, { target: { value: "second" } });
    fireEvent.blur(again);
    await waitFor(async () => expect((await storedNotes())[0]?.content).toBe("second"));
    expect(screen.queryByText(/changed outside the app/)).toBeNull();
  });

  it("refuses to add a filename that already exists, without calling the API", async () => {
    await setup([{ filename: "cv.md", content: "a" }]);
    const spy = vi.spyOn(window.api.profiles, "updateNote");
    fireEvent.click(screen.getByText("Add Markdown file"));
    fireEvent.change(filenameField(), { target: { value: "cv" } });
    fireEvent.submit(filenameField().closest("form")!);
    expect(await screen.findByText("A file named “cv.md” already exists.")).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it("overwrites an existing note on drop using its stored revision", async () => {
    const onChange = vi.fn();
    await setup([{ filename: "cv.md", content: "old" }], onChange);
    const spy = vi.spyOn(window.api.profiles, "updateNote");
    const revision = (await storedNotes())[0]!.revision;
    const file = new File(["newer"], "cv.md", { type: "text/markdown" });
    fireEvent.drop(screen.getByTestId("refs-list"), { dataTransfer: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "cv.md", expectedRevision: revision }),
    );
    const next = onChange.mock.calls[0]![0] as ProfileNoteDto[];
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ filename: "cv.md", content: "newer" });
    expect(screen.queryByText(/changed outside the app/)).toBeNull();
  });
});

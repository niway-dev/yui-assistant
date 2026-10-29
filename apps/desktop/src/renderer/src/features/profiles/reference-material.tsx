import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { FileText, Plus, X } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ProfileNoteDto } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { ConfirmDialog } from "./confirm-dialog";
import { NoteEditor } from "./note-editor";
import styles from "./reference-material.module.css";

export interface ReferenceMaterialProps {
  slug: string;
  notes: ProfileNoteDto[];
  onNotesChange: (notes: ProfileNoteDto[]) => void;
  disabled?: boolean;
}

/** UTF-8 size of a note as "812 B" / "4 KB". */
function formatSize(content: string): string {
  const bytes = new TextEncoder().encode(content).length;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb < 10 ? Math.round(kb * 10) / 10 : Math.round(kb)} KB`;
}

/** `File.text()` is missing in some environments (jsdom); fall back to FileReader. */
function readFile(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsText(file);
  });
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** "Reference material": the profile's `context/*.md` notes as a file list. */
export function ReferenceMaterial({
  slug,
  notes,
  onNotesChange,
  disabled = false,
}: ReferenceMaterialProps) {
  const t = useTranslations();
  const [adding, setAdding] = useState(false);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Async handlers (autosave, multi-file drop) must see the latest list, not a stale closure.
  const notesRef = useRef(notes);
  notesRef.current = notes;

  const commit = (next: ProfileNoteDto[]): void => {
    notesRef.current = next;
    onNotesChange(next);
  };

  const upsert = (note: ProfileNoteDto): void =>
    commit(
      notesRef.current.some((n) => n.filename === note.filename)
        ? notesRef.current.map((n) => (n.filename === note.filename ? note : n))
        : [...notesRef.current, note],
    );

  const writeNote = async (
    name: string,
    content: string,
    expectedRevision: string | null,
  ): Promise<ProfileNoteDto | null> => {
    try {
      const result = await window.api.profiles.updateNote({
        slug,
        filename: name,
        content,
        expectedRevision,
      });
      if (result.ok) return result.value;
      setError(result.error.message);
    } catch (e) {
      setError(messageOf(e));
    }
    return null;
  };

  const handleAdd = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = filename.trim();
    if (!trimmed) return;
    setError(null);
    const name = trimmed.toLowerCase().endsWith(".md") ? trimmed : `${trimmed}.md`;
    if (notesRef.current.some((n) => n.filename === name)) {
      setError(t("profiles.refsExists", { filename: name }));
      return;
    }
    const created = await writeNote(name, "", null);
    if (!created) return;
    upsert(created);
    setEditing(created.filename);
    setAdding(false);
    setFilename("");
  };

  const handleDrop = async (event: DragEvent): Promise<void> => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    setError(null);
    const files = Array.from(event.dataTransfer?.files ?? []);
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith(".md")) {
        setError(t("profiles.refsOnlyMarkdown"));
        continue;
      }
      let content: string;
      try {
        content = await readFile(file);
      } catch (e) {
        setError(messageOf(e));
        continue;
      }
      // A same-named file is a newer copy: overwrite it against its current revision.
      const existing = notesRef.current.find((n) => n.filename === file.name);
      const saved = await writeNote(file.name, content, existing ? existing.revision : null);
      if (saved) upsert(saved);
    }
  };

  const handleDelete = async (name: string): Promise<void> => {
    setDeleting(null);
    setError(null);
    try {
      const result = await window.api.profiles.deleteNote({
        slug,
        filename: name,
        confirmed: true,
      });
      if (result.ok) {
        if (editing === name) setEditing(null);
        commit(notesRef.current.filter((n) => n.filename !== name));
      } else {
        setError(result.error.message);
      }
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const openAdd = (): void => {
    setError(null);
    setAdding(true);
  };

  return (
    <section className={styles.root}>
      <div className={styles.header}>
        <h3 className={styles.title}>{t("profiles.refsTitle")}</h3>
        <button type="button" className={styles.addLink} disabled={disabled} onClick={openAdd}>
          <Plus size={12} aria-hidden="true" />
          {t("profiles.refsAdd")}
        </button>
      </div>
      {/* Says what this material is for, so it is never confused with a script (ADR-0090). */}
      <p className={styles.hint} data-testid="refs-hint">
        {t("profiles.refsHint")}
      </p>

      <div
        className={[styles.list, dragging && styles.listDragging].filter(Boolean).join(" ")}
        data-testid="refs-list"
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(event) => void handleDrop(event)}
      >
        {notes.length === 0 && !adding && (
          <button type="button" className={styles.empty} disabled={disabled} onClick={openAdd}>
            {t("profiles.refsEmpty")}
          </button>
        )}

        {notes.map((note) => {
          const open = editing === note.filename;
          return (
            <div key={note.filename} className={styles.item}>
              <div className={styles.row}>
                <FileText size={15} className={styles.icon} aria-hidden="true" />
                <span className={styles.name}>{note.filename}</span>
                <span className={styles.meta}>{formatSize(note.content)}</span>
                <span className={styles.spacer} />
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => setEditing(open ? null : note.filename)}
                >
                  {open ? t("profiles.refsDone") : t("profiles.refsEdit")}
                </Button>
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={`${t("profiles.deleteNote")} ${note.filename}`}
                  disabled={disabled}
                  onClick={() => setDeleting(note.filename)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              {open && (
                <div className={styles.editor}>
                  <NoteEditor
                    slug={slug}
                    note={note}
                    embedded
                    onSaved={upsert}
                    onDeleted={(name) =>
                      commit(notesRef.current.filter((n) => n.filename !== name))
                    }
                  />
                </div>
              )}
            </div>
          );
        })}

        {adding && (
          <form className={styles.form} onSubmit={(event) => void handleAdd(event)}>
            <TextField
              autoFocus
              value={filename}
              placeholder={t("profiles.refsFilenamePlaceholder")}
              aria-label={t("profiles.refsFilenamePlaceholder")}
              onChange={(event) => setFilename(event.target.value)}
            />
            <Button type="submit" variant="primary" disabled={disabled || !filename.trim()}>
              {t("profiles.refsAdd")}
            </Button>
          </form>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title={t("profiles.deleteNoteConfirmTitle")}
          description={t("profiles.deleteNoteConfirmDescription", { filename: deleting })}
          confirmLabel={t("profiles.deleteNote")}
          onConfirm={() => void handleDelete(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

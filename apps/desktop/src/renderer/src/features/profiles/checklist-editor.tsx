import { useState, type KeyboardEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Button } from "@renderer/ui/button";
import styles from "./profiles.module.css";

/** A list marker (`- `, `* `, `1. `) and any `[ ]`/`[x]` box at the start of a line. */
const PREFIX = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?)/;

interface Row {
  /** Index of the line in the checklist text — the row's identity. */
  index: number;
  prefix: string;
  text: string;
}

function toRows(text: string): { lines: string[]; rows: Row[] } {
  const lines = text.split("\n");
  const rows: Row[] = [];
  lines.forEach((line, index) => {
    if (line.trim() === "") return;
    const prefix = PREFIX.exec(line)?.[1] ?? "";
    rows.push({ index, prefix, text: line.slice(prefix.length) });
  });
  return { lines, rows };
}

export interface ChecklistEditorProps {
  /** The raw `checklist.md` text — the editor is a row view over it, not a second copy. */
  text: string;
  disabled: boolean;
  /** `immediate` for a discrete action (remove, reorder, add) that has no blur to save it. */
  onChange: (text: string, options?: { immediate?: boolean }) => void;
  /** Persist now, on blur of an item. */
  onCommit: () => void;
}

/**
 * The checklist template as the design draws it: one bordered row per item
 * with up, down and remove, and an "add item" row that takes Enter.
 *
 * It edits the same markdown text the autosave region holds, line by line, so
 * a line this editor does not understand (a heading, a note) is kept and
 * shows as a row rather than being rewritten. A line keeps its own bullet; a
 * new item gets `- `.
 */
export function ChecklistEditor({ text, disabled, onChange, onCommit }: ChecklistEditorProps) {
  const t = useTranslations();
  const [draft, setDraft] = useState("");
  const { lines, rows } = toRows(text);

  const write = (next: string[], immediate = false): void =>
    onChange(next.join("\n"), immediate ? { immediate } : undefined);

  const edit = (row: Row, value: string): void => {
    const next = [...lines];
    next[row.index] = row.prefix + value;
    write(next);
  };

  const remove = (row: Row): void => {
    write(
      lines.filter((_, index) => index !== row.index),
      true,
    );
  };

  const move = (position: number, delta: -1 | 1): void => {
    const here = rows[position];
    const there = rows[position + delta];
    if (!here || !there) return;
    const next = [...lines];
    next[here.index] = lines[there.index] ?? "";
    next[there.index] = lines[here.index] ?? "";
    write(next, true);
  };

  const add = (): void => {
    const value = draft.trim();
    if (!value) return;
    const kept = text.replace(/\s+$/, "");
    write([...(kept === "" ? [] : kept.split("\n")), `- ${value}`], true);
    setDraft("");
  };

  const onAddKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    add();
  };

  return (
    <div className={styles.box} role="list" aria-label={t("profiles.checklistTitle")}>
      {rows.map((row, position) => (
        <div key={row.index} className={styles.checkRow} role="listitem">
          <input
            className={styles.checkInput}
            value={row.text}
            disabled={disabled}
            aria-label={t("profiles.checklistItem", { n: String(position + 1) })}
            onChange={(event) => edit(row, event.target.value)}
            onBlur={onCommit}
          />
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.checkAction}
            disabled={disabled || position === 0}
            aria-label={t("profiles.checklistMoveUp")}
            onClick={() => move(position, -1)}
          >
            <ChevronUp className={styles.checkActionIcon} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.checkAction}
            disabled={disabled || position === rows.length - 1}
            aria-label={t("profiles.checklistMoveDown")}
            onClick={() => move(position, 1)}
          >
            <ChevronDown className={styles.checkActionIcon} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.checkAction}
            disabled={disabled}
            aria-label={t("profiles.checklistRemove")}
            onClick={() => remove(row)}
          >
            <X className={styles.checkActionIcon} aria-hidden="true" />
          </Button>
        </div>
      ))}
      <div className={styles.checkRow}>
        <input
          className={styles.checkInput}
          value={draft}
          disabled={disabled}
          placeholder={t("profiles.checklistAddPlaceholder")}
          aria-label={t("profiles.checklistAddPlaceholder")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onAddKey}
        />
      </div>
    </div>
  );
}

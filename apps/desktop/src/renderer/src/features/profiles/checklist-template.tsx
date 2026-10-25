import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, ChevronUp, GripVertical, Plus, X } from "lucide-react";
import { Button } from "@renderer/ui/button";
import styles from "./checklist-template.module.css";

export interface ChecklistTemplateProps {
  /** One "- item" line per entry, the same shape `checklist.md` is written in. */
  text: string;
  disabled?: boolean;
  onChange: (text: string) => void;
  /** Called on blur of any item, so the autosave region can flush. */
  onFlush?: () => void;
}

// Same line shapes `parseChecklist` (packages/overlay-core/src/checklist.ts)
// accepts: a `-` / `*` bullet, optionally followed by a `[ ]` / `[x]` marker
// that is stripped. Blank lines and non-bullet lines are ignored.
const BULLET_PATTERN = /^[-*][ \t]+(.*)$/;
const CHECKBOX_PATTERN = /^\[[ xX]\][ \t]+(.*)$/;

/**
 * Items derive from `text` on every render. Unlike `parseChecklist` this keeps
 * empty bullets (so a row being retyped does not vanish mid-edit), keeps
 * trailing spaces (so a space can be typed between words) and never dedupes:
 * `checklist.ts` derives content-addressed ids and suffixes duplicates, but
 * here rows are keyed by index, so two identical lines stay two rows.
 */
function parseItems(text: string): string[] {
  const items: string[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const bullet = BULLET_PATTERN.exec(line);
    if (!bullet) continue;
    const checkbox = CHECKBOX_PATTERN.exec(bullet[1]!);
    items.push(checkbox ? checkbox[1]! : bullet[1]!);
  }
  return items;
}

function serializeItems(items: readonly string[]): string {
  if (items.length === 0) return "";
  return `${items.map((item) => `- ${item}`).join("\n")}\n`;
}

export function ChecklistTemplate({ text, disabled, onChange, onFlush }: ChecklistTemplateProps) {
  const t = useTranslations();
  const [draft, setDraft] = useState("");
  const items = parseItems(text);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const addRef = useRef<HTMLInputElement | null>(null);
  // Row to focus once the re-render that follows a move/remove has landed.
  const pendingFocus = useRef<number | "add" | null>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    (target === "add" ? addRef.current : inputRefs.current[target])?.focus();
  });

  const commit = (next: string[]) => onChange(serializeItems(next));
  const edit = (index: number, value: string) =>
    commit(items.map((item, i) => (i === index ? value : item)));
  const remove = (index: number) => {
    pendingFocus.current = index < items.length - 1 ? index : "add";
    commit(items.filter((_, i) => i !== index));
  };
  const label = (key: "Up" | "Down" | "Remove", item: string, index: number) =>
    item.trim()
      ? t(`profiles.tpl${key}Item`, { item: item.trim() })
      : `${t(`profiles.tpl${key}`)} ${index + 1}`;
  const addDraft = () => {
    const value = draft.trim();
    if (!value) return false;
    commit([...items, value]);
    setDraft("");
    return true;
  };
  const move = (index: number, delta: -1 | 1) => {
    pendingFocus.current = index + delta;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved!);
    commit(next);
  };

  return (
    <section className={styles.root}>
      <header className={styles.header}>
        <h3 className={styles.title}>{t("profiles.tplTitle")}</h3>
        <span className={styles.hint}>{t("profiles.tplHint")}</span>
      </header>
      <div className={styles.list}>
        {items.map((item, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- duplicates are allowed, so index is the identity
          <div className={styles.row} key={index}>
            <GripVertical className={styles.grip} size={13} aria-hidden="true" />
            <input
              ref={(node) => {
                inputRefs.current[index] = node;
              }}
              className={styles.input}
              value={item}
              disabled={disabled}
              aria-label={item || `${t("profiles.tplTitle")} ${index + 1}`}
              onChange={(event) => edit(index, event.target.value)}
              onBlur={() => onFlush?.()}
            />
            <Button
              variant="ghost"
              iconOnly
              className={styles.action}
              aria-label={label("Up", item, index)}
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
            >
              <ChevronUp size={14} aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              iconOnly
              className={styles.action}
              aria-label={label("Down", item, index)}
              disabled={disabled || index === items.length - 1}
              onClick={() => move(index, 1)}
            >
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              iconOnly
              className={`${styles.action} ${styles.remove}`}
              aria-label={label("Remove", item, index)}
              disabled={disabled}
              onClick={() => remove(index)}
            >
              <X size={14} aria-hidden="true" />
            </Button>
          </div>
        ))}
        <div className={styles.row}>
          <Plus className={styles.grip} size={13} aria-hidden="true" />
          <input
            ref={addRef}
            className={styles.input}
            value={draft}
            disabled={disabled}
            placeholder={t("profiles.tplAdd")}
            aria-label={t("profiles.tplAdd")}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              addDraft();
              onFlush?.();
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addDraft();
            }}
          />
        </div>
      </div>
    </section>
  );
}

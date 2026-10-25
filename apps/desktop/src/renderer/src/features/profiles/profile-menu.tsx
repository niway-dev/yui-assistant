import { useEffect, useRef, useState } from "react";
import { Copy, Ellipsis, Play, Trash2, type LucideIcon } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import styles from "./profile-editor.module.css";

export interface ProfileMenuProps {
  onDuplicate: () => void;
  onStartCall: () => void;
  onDelete: () => void;
}

/**
 * The ellipsis button and its menu, drawn in the DOM (ADR-0073): a native or
 * OS-level menu would appear in a screen share while Yui is hidden. Closes on
 * an outside click, Escape, or choosing an item.
 */
export function ProfileMenu({ onDuplicate, onStartCall, onDelete }: ProfileMenuProps) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const item = (Glyph: LucideIcon, label: string, action: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      className={`${styles.menuItem} ${danger ? styles.menuItemDanger : ""}`}
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      <Glyph size={14} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <div className={styles.menuRoot} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.moreButton}
        aria-label={t("profiles.more")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          {item(Copy, t("profiles.menuDuplicate"), onDuplicate)}
          {item(Play, t("profiles.menuStartCall"), onStartCall)}
          {item(Trash2, t("profiles.deleteProfile"), onDelete, true)}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

const OPTIONS = '[role="option"]:not([aria-disabled="true"])';
const PAGE = 10;
/** A prefix typed with less than this between keystrokes narrows the same search. */
const TYPE_AHEAD_MS = 500;

/**
 * Where the first focus lands when the list appears: the selected option (else
 * the first), the first or last one, or the first option whose label starts
 * with the typed text (the select's trigger opens the list that way).
 */
export type ListboxInitialFocus = "selected" | "first" | "last" | { typed: string };

/**
 * The index type-ahead moves to, or `null` when nothing matches. One character
 * (or the same character repeated) cycles through the options starting with it,
 * beginning after `current`; a longer prefix searches from `current` itself so
 * the focused option stays when it still matches.
 */
export function typeAheadMatch(labels: string[], current: number, typed: string): number | null {
  const text = typed.toLowerCase();
  if (text === "") return null;
  const cycling = [...text].every((char) => char === text[0]);
  const query = cycling ? text[0]! : text;
  const start = cycling ? current + 1 : Math.max(current, 0);
  for (let step = 0; step < labels.length; step += 1) {
    const index = (start + step) % labels.length;
    if (labels[index]!.toLowerCase().startsWith(query)) return index;
  }
  return null;
}

const labelOf = (option: HTMLElement): string => (option.textContent ?? "").trim();
export const isTypeAheadKey = (event: KeyboardEvent): boolean =>
  event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;

/**
 * The popover's `role="listbox"`: arrow keys move focus between its options
 * (wrapping; Home/End and PageUp/PageDown jump), typing a letter moves to the
 * option starting with it, Enter and Space choose the focused one by clicking
 * it, and the option that is already selected — else the first — has focus the
 * moment the list appears. Options are plain elements the list finds by role,
 * so a disabled one (`aria-disabled`) is skipped by the keys as well as by the
 * mouse.
 *
 * `onDismiss` (Esc) and `onSelect` (Tab, which commits the focused option and
 * lets focus move on) are for a list that owns its own lifetime, like the
 * in-window `Select`; the rail's menus leave them out because their window
 * handles Esc.
 */
export function Listbox({
  id,
  label,
  labelledBy,
  initialFocus = "selected",
  onDismiss,
  onSelect,
  children,
}: {
  id?: string;
  label?: string;
  labelledBy?: string;
  initialFocus?: ListboxInitialFocus;
  onDismiss?: () => void;
  onSelect?: (option: HTMLElement) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });

  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const options = Array.from(list.querySelectorAll<HTMLElement>(OPTIONS));
    let target: HTMLElement | undefined;
    if (initialFocus === "first") target = options[0];
    else if (initialFocus === "last") target = options[options.length - 1];
    else if (typeof initialFocus === "object") {
      const index = typeAheadMatch(options.map(labelOf), -1, initialFocus.typed);
      target = index === null ? options[0] : options[index];
    } else {
      target =
        list.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ?? options[0];
    }
    target?.focus();
    // Only the moment the list appears decides where focus starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" && onDismiss) {
      event.preventDefault();
      onDismiss();
      return;
    }
    const options = Array.from(ref.current?.querySelectorAll<HTMLElement>(OPTIONS) ?? []);
    if (options.length === 0) return;
    const current = options.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    switch (event.key) {
      case "ArrowDown":
        next = current < 0 ? 0 : (current + 1) % options.length;
        break;
      case "ArrowUp":
        next = current < 0 ? options.length - 1 : (current - 1 + options.length) % options.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = options.length - 1;
        break;
      case "PageDown":
        next = Math.min(Math.max(current, 0) + PAGE, options.length - 1);
        break;
      case "PageUp":
        next = Math.max(Math.max(current, 0) - PAGE, 0);
        break;
      case "Enter":
      case " ":
        if (current >= 0) {
          event.preventDefault();
          options[current]!.click();
        }
        return;
      case "Tab":
        if (current >= 0) onSelect?.(options[current]!);
        return;
      default:
        if (!isTypeAheadKey(event)) return;
        {
          const now = Date.now();
          const text =
            now - typed.current.at < TYPE_AHEAD_MS ? typed.current.text + event.key : event.key;
          typed.current = { text, at: now };
          next = typeAheadMatch(options.map(labelOf), current, text);
          event.preventDefault();
          if (next === null) return;
        }
    }
    event.preventDefault();
    options[next]?.focus();
  };

  return (
    // The keys are handled here, on the list, because the options inside it are
    // the focusable things; the list itself is never focused.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      ref={ref}
      id={id}
      role="listbox"
      aria-label={label}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

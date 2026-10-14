import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

const OPTIONS = '[role="option"]:not([aria-disabled="true"])';

/**
 * The popover's `role="listbox"`: arrow keys move focus between its options
 * (wrapping, Home/End to the ends), Enter and Space choose the focused one by
 * clicking it, and the option that is already selected — else the first — has
 * focus the moment the list appears. Options are plain elements the list finds
 * by role, so a disabled one (`aria-disabled`) is skipped by the keys as well
 * as by the mouse.
 */
export function Listbox({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const target =
      list.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ??
      list.querySelector<HTMLElement>(OPTIONS);
    target?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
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
      case "Enter":
      case " ":
        if (current >= 0) {
          event.preventDefault();
          options[current]!.click();
        }
        return;
      default:
        return;
    }
    event.preventDefault();
    options[next]?.focus();
  };

  return (
    // The keys are handled here, on the list, because the options inside it are
    // the focusable things; the list itself is never focused.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div ref={ref} role="listbox" aria-label={label} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

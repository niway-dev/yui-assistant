import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { isTypeAheadKey, Listbox, type ListboxInitialFocus } from "./listbox";
import styles from "./select.module.css";
import { usePopoverPosition } from "./use-popover-position";

/**
 * A select drawn entirely inside the window that owns it: a `role="combobox"`
 * button and, while open, a `role="listbox"` popover portalled to the
 * document body.
 *
 * It is not the native `<select>` on purpose. Every Yui window is excluded
 * from screen sharing with `setContentProtection`, which covers every pixel
 * the window paints. Chromium shows a native picker as an OS popup window of
 * its own, which that call never reaches, so it was visible in a share. Pixels
 * inside the window are hidden with it, whatever their `z-index`.
 *
 * The API stays source-compatible with the native one (`value`,
 * `onChange(event.target.value)`, `<option>` children) so call sites read the
 * same. Keyboard and ARIA follow the WAI-ARIA "select-only combobox" pattern.
 */

export interface SelectChangeEvent {
  /** Shaped like the native event so `event.target.value` keeps compiling at every call site. */
  target: { value: string };
}

export interface SelectProps {
  value: string;
  onChange: (event: SelectChangeEvent) => void;
  disabled?: boolean;
  className?: string;
  /** One of the two names the control: the trigger is the combobox and needs an accessible name. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
  /** `<option>` elements (mapped to `SelectOption`) or `SelectOption` elements. */
  children: ReactNode;
}

interface SelectOptionProps {
  value: string;
  disabled?: boolean;
  children?: ReactNode;
}

/**
 * The in-window option. `<option>` children are converted to this; a custom
 * component that wraps an option must return it, because `Select` only reads
 * its direct children. It renders nothing itself — `Select` draws the options.
 */
export function SelectOption(_props: SelectOptionProps): null {
  return null;
}

function readOptions(children: ReactNode): SelectOptionProps[] {
  const options: SelectOptionProps[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      options.push(
        ...readOptions((child as ReactElement<{ children?: ReactNode }>).props.children),
      );
      return;
    }
    if (child.type === "option" || child.type === SelectOption) {
      const { value, disabled, children: label } = (child as ReactElement<SelectOptionProps>).props;
      options.push({ value: String(value), disabled, children: label });
    }
  });
  return options;
}

export function Select({
  value,
  onChange,
  disabled,
  className,
  id,
  children,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SelectProps) {
  const options = readOptions(children);
  const selected = options.find((option) => option.value === value);
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ initialFocus: ListboxInitialFocus } | null>(null);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(null);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const choose = (next: string, returnFocus = true): void => {
    close(returnFocus);
    if (next !== value) onChange({ target: { value: next } });
  };

  // Outside the open list nothing should stay open: a click elsewhere, the
  // window losing focus, a resize, or an ancestor scrolling (the list is
  // `position: fixed`, so it would be left floating where the trigger was).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (event: Event): void => {
      if (popoverRef.current?.contains(event.target as Node)) return;
      close(false);
    };
    const dismiss = (): void => close(false);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("resize", dismiss);
    };
  }, [open, close]);

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    // Enter and Space reach `onClick` as a native button click.
    let initialFocus: ListboxInitialFocus | null = null;
    switch (event.key) {
      case "ArrowDown":
        initialFocus = "selected";
        break;
      case "ArrowUp":
        initialFocus = selected ? "selected" : "last";
        break;
      case "Home":
        initialFocus = "first";
        break;
      case "End":
        initialFocus = "last";
        break;
      default:
        if (isTypeAheadKey(event)) initialFocus = { typed: event.key };
    }
    if (!initialFocus) return;
    event.preventDefault();
    setOpen({ initialFocus });
  };

  const position = usePopoverPosition(triggerRef, popoverRef, open !== null);

  // The key handler on the popover keeps an Esc or Tab meant for the list from
  // reaching a parent that listens for it (the portal bubbles through React).
  const keepKeys = (event: KeyboardEvent<HTMLDivElement>): void => event.stopPropagation();
  const scrollIntoView = (event: FocusEvent<HTMLDivElement>): void => {
    event.target.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open !== null}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        data-value={value}
        className={[styles.trigger, className].filter(Boolean).join(" ")}
        onClick={() => (open ? close(true) : setOpen({ initialFocus: "selected" }))}
        onKeyDown={onTriggerKeyDown}
      >
        <span className={styles.label}>{selected?.children}</span>
        <ChevronDown size={12} strokeWidth={2.5} className={styles.chevron} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          // The wrapper only keeps events from the list away from React
          // ancestors; the list inside it is the interactive element.
          // eslint-disable-next-line jsx-a11y/no-static-element-interactions
          <div
            ref={popoverRef}
            className={styles.popover}
            style={position?.style}
            data-placement={position?.placement}
            data-measured={position ? "" : undefined}
            onKeyDown={keepKeys}
            onFocus={scrollIntoView}
          >
            <Listbox
              id={listboxId}
              label={ariaLabel}
              labelledBy={ariaLabelledBy}
              initialFocus={open.initialFocus}
              onDismiss={() => close(true)}
              onSelect={(option) => choose(option.dataset.value ?? "")}
            >
              {options.map((option) => {
                const isSelected = option.value === value;
                return (
                  <div
                    key={option.value}
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    data-value={option.value}
                    className={styles.option}
                    // A disabled option takes no focus, so the keys keep working from where they were.
                    onMouseDown={(event) => {
                      if (option.disabled) event.preventDefault();
                    }}
                    onClick={() => {
                      if (!option.disabled) choose(option.value);
                    }}
                  >
                    <span className={styles.optionLabel}>{option.children}</span>
                    {isSelected && <Check size={14} className={styles.check} aria-hidden="true" />}
                  </div>
                );
              })}
            </Listbox>
          </div>,
          document.body,
        )}
    </>
  );
}

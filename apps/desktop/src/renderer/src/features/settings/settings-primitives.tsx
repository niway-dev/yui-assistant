import type { ReactNode } from "react";
import styles from "./settings-primitives.module.css";

/**
 * The small set of building blocks every Settings section is drawn from: a
 * bordered card of rows, a row, a switch, a footnote and a status pill. Only
 * what the design repeats across sections lives here; anything one section
 * uses once stays in that section's own file.
 */

interface SettingsCardProps {
  children: ReactNode;
  "data-testid"?: string;
}

/** A bordered group of rows; rows inside it are separated by hairlines. */
export function SettingsCard({ children, "data-testid": testId }: SettingsCardProps) {
  return (
    <div className={styles.card} data-testid={testId}>
      {children}
    </div>
  );
}

interface SettingsRowProps {
  title: ReactNode;
  description?: ReactNode;
  /** Drawn on the right, vertically centred: a switch, a select, a button. */
  control?: ReactNode;
  /** Drawn before the text: an icon tile. */
  leading?: ReactNode;
  "data-testid"?: string;
}

/** One setting: its title and a short description on the left, its control on the right. */
export function SettingsRow({
  title,
  description,
  control,
  leading,
  "data-testid": testId,
}: SettingsRowProps) {
  return (
    <div className={styles.row} data-testid={testId}>
      {leading}
      <div className={styles.rowText}>
        <div className={styles.rowTitle}>{title}</div>
        {description && <div className={styles.rowDescription}>{description}</div>}
      </div>
      {control && <div className={styles.rowControl}>{control}</div>}
    </div>
  );
}

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** The accessible name — a switch has no visible label of its own. */
  label: string;
  disabled?: boolean;
}

/** An on/off control: a `role="switch"` button whose `aria-checked` is the state. */
export function Switch({ checked, onCheckedChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={styles.switch}
      onClick={() => onCheckedChange(!checked)}
    >
      <span className={styles.switchThumb} aria-hidden="true" />
    </button>
  );
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  /** The accessible name of the group. */
  label: string;
  disabled?: boolean;
  "data-testid"?: string;
}

/**
 * A short in-DOM choice among a few options (a native `<select>` would be
 * drawn by the OS outside the window's content protection, ADR-0073). A
 * `radiogroup` of `radio` buttons, `aria-checked` marking the chosen one.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  disabled = false,
  "data-testid": testId,
}: SegmentedControlProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={styles.segmented} data-testid={testId}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={disabled}
          className={styles.segment}
          onClick={() => {
            if (option.value !== value) onValueChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A quiet note under a card: what a section does not do, or where something else lives. */
export function SettingsFootnote({ children }: { children: ReactNode }) {
  return <p className={styles.footnote}>{children}</p>;
}

export type StatusPillTone = "neutral" | "accent" | "ok" | "warn" | "danger";

/** A short status word in a pill: neutral, the share-visible accent, ready (green), a warning, or a refusal. */
export function StatusPill({
  tone = "neutral",
  children,
}: {
  tone?: StatusPillTone;
  children: ReactNode;
}) {
  return (
    <span className={styles.pill} data-tone={tone}>
      {children}
    </span>
  );
}

import styles from "./segmented.module.css";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  /** `null` when none of the options describes the stored state (a legacy value); nothing is then drawn pressed. */
  value: T | null;
  onChange: (value: T) => void;
  "aria-label": string;
  disabled?: boolean;
}

/**
 * A two- or three-way choice drawn as one pill of buttons, for a setting whose
 * options are few and short enough to read at once (a select would hide them).
 * A radio group: the pressed option is `aria-checked`, and the state is said
 * with fills, never with the cursor (ADR-0080).
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
  disabled = false,
}: SegmentedProps<T>) {
  return (
    <div className={styles.group} role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={disabled}
          className={styles.option}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

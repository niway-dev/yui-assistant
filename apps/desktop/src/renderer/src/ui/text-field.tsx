import type { ComponentPropsWithRef } from "react";
import styles from "./text-field.module.css";

/**
 * `ComponentPropsWithRef<"input">` rather than `InputHTMLAttributes` so a
 * caller can hold the underlying `<input>`. React 19 passes `ref` as a plain
 * prop, and the props already spread onto the `<input>`, so this is a
 * type-only widening — correct for a field component whether or not anything
 * currently takes a ref to one.
 */
export function TextField({ className, ...props }: Omit<ComponentPropsWithRef<"input">, "title">) {
  return <input className={[styles.input, className].filter(Boolean).join(" ")} {...props} />;
}

import type { ComponentPropsWithRef } from "react";
import styles from "./text-field.module.css";

/**
 * `ComponentPropsWithRef<"input">` rather than `InputHTMLAttributes` so a
 * caller can hold the underlying `<input>` — the session panel focuses its
 * composer when the widget's Ask is pressed, and the composer is this field.
 * React 19 passes `ref` as a plain prop, and the props already spread onto the
 * `<input>`, so this is a type-only widening.
 */
export function TextField({ className, ...props }: ComponentPropsWithRef<"input">) {
  return <input className={[styles.input, className].filter(Boolean).join(" ")} {...props} />;
}

import type { ButtonHTMLAttributes } from "react";
import styles from "./button.module.css";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "screen";

/**
 * No `title`: the OS draws native tooltips outside the window's content
 * protection, so they show up in a screen share (CLAUDE.md, ADR-0073).
 */
interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  variant?: Variant;
  /** Square padding, for a button whose content is a single glyph. */
  iconOnly?: boolean;
}

export function Button({
  variant = "secondary",
  iconOnly = false,
  className,
  type = "button",
  ...props
}: ButtonProps) {
  const classes = [styles.button, styles[variant], iconOnly && styles.icon, className]
    .filter(Boolean)
    .join(" ");

  return <button type={type} className={classes} {...props} />;
}

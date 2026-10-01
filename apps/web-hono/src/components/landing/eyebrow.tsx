import type { ReactNode } from "react";

/** The semantic palette as each section's eyebrow colour (issue #86: "Eyebrow
 * colour = the semantic palette"). Mono, uppercase, letter-spaced. */
export type EyebrowColor = "call" | "thinking" | "brand-text" | "screen" | "grey";

const COLOR_CLASS: Record<EyebrowColor, string> = {
  call: "text-call",
  thinking: "text-thinking",
  "brand-text": "text-brand-text",
  screen: "text-screen",
  grey: "text-eyebrow-grey",
};

export function Eyebrow({ color, children }: { color: EyebrowColor; children: ReactNode }) {
  return (
    <p className={`font-mono text-xs font-medium uppercase tracking-[0.2em] ${COLOR_CLASS[color]}`}>
      {children}
    </p>
  );
}

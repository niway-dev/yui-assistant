import styles from "./yui-face.module.css";

/**
 * Yui, the product's llama mascot, as a stateful face.
 *
 * One SVG (assets/yui/yui.svg re-drawn as parts: blob, eyes, spark marks) and
 * five states, so every screen that used to show a bare "Loading…" or a "…"
 * placeholder can show the same character doing the thing instead:
 *
 * - `idle`     — resting face, sparks on. The brand mark.
 * - `looking`  — eyes scanning side to side: reading the screen or a file.
 * - `thinking` — gentle bob while an answer is being worked out.
 * - `ready`    — sparks pop: the answer arrived.
 * - `failed`   — tilted, droopy eyes, no sparks: something went wrong.
 *
 * Colours come from the theme's `--yui-*` tokens; `tone="pink"` flips the
 * body to the screen-accent pink with warm sparks (the app-icon treatment)
 * without any consumer touching a fill.
 *
 * Decorative by default (`aria-hidden`); pass `label` when the face is the
 * only thing announcing the state, and it becomes a named `img`.
 */

export const YUI_STATES = ["idle", "looking", "thinking", "ready", "failed"] as const;
export type YuiState = (typeof YUI_STATES)[number];

export interface YuiFaceProps {
  state?: YuiState;
  /** Rendered height in px; width follows the asset's aspect ratio. */
  size?: number;
  /** Accessible name. Absent → decorative (`aria-hidden`). */
  label?: string;
  /** `light` is the in-app default; `pink` is the brand-tile treatment. */
  tone?: "light" | "pink";
  className?: string;
}

/** The body outline from assets/yui/yui.svg, without the eye subpaths. */
const BLOB =
  "M24.7167 59.574C42.2286 42.8356 66.8006 35.2215 90.9628 36.0642C115.124 " +
  "36.9071 138.932 46.2076 154.917 63.3699C170.917 80.5489 179.034 105.56 " +
  "171.877 137.707L171.872 137.733L171.863 137.759C165.194 157.487 149.652 " +
  "170.609 130.571 178.095L130.534 178.11L130.494 178.119C104.489 183.739 " +
  "71.8272 183.441 45.8192 179.793L45.7772 179.787L45.7372 179.774C21.6298 " +
  "172.103 3.24849 158.034 0.892438 137.655C-3.21015 102.165 7.19116 76.3255 " +
  "24.7167 59.574Z";

const SPARKS = "M139 27.5013L149.5 6.00134M160 48.5013L181.5 37.5013";

export function YuiFace({
  state = "idle",
  size = 32,
  label,
  tone = "light",
  className,
}: YuiFaceProps) {
  return (
    <svg
      // Padded beyond the asset's 188×183 so tilts and spark pops never clip.
      viewBox="-10 -10 208 203"
      height={size}
      width={size * (208 / 203)}
      className={[styles.face, className].filter(Boolean).join(" ")}
      data-state={state}
      data-tone={tone}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path
        className={styles.sparks}
        d={SPARKS}
        fill="none"
        strokeWidth="12"
        strokeLinecap="round"
      />
      <g className={styles.body}>
        <path className={styles.blob} d={BLOB} />
        <g className={styles.eyes}>
          <ellipse cx="56.9" cy="116.6" rx="13.5" ry="22" />
          <ellipse cx="116.9" cy="116.6" rx="13.5" ry="22" />
        </g>
      </g>
    </svg>
  );
}

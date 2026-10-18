/**
 * Yui's mascot, web-landing treatment.
 *
 * Source of the body outline: the `BLOB` constant in
 * apps/desktop/src/renderer/src/ui/yui-face.tsx (itself redrawn from
 * assets/yui/yui.svg). Copied verbatim rather than imported — the desktop
 * app's face is a *light* body with a dark face and pink sparks (its own
 * `--yui-body` / `--yui-face` tokens), while issue #86 specifies the web
 * mascot as the opposite: a **dark** rounded blob with two plain white oval
 * eyes and no mouth. Same silhouette, deliberately different treatment, so
 * this is a sibling component rather than a shared one with a `tone` prop —
 * see the issue's own open question ("the mascot has two designs... decide
 * whether they are one character"), left unresolved by this issue, so the
 * two stay separate until that's decided.
 */

const BLOB =
  "M24.7167 59.574C42.2286 42.8356 66.8006 35.2215 90.9628 36.0642C115.124 " +
  "36.9071 138.932 46.2076 154.917 63.3699C170.917 80.5489 179.034 105.56 " +
  "171.877 137.707L171.872 137.733L171.863 137.759C165.194 157.487 149.652 " +
  "170.609 130.571 178.095L130.534 178.11L130.494 178.119C104.489 183.739 " +
  "71.8272 183.441 45.8192 179.793L45.7772 179.787L45.7372 179.774C21.6298 " +
  "172.103 3.24849 158.034 0.892438 137.655C-3.21015 102.165 7.19116 76.3255 " +
  "24.7167 59.574Z";

export type YuiMascotVariant = "open" | "closed" | "sparks";

export interface YuiMascotProps {
  variant?: YuiMascotVariant;
  size?: number;
  className?: string;
  /**
   * A stronger, wider violet glow behind the mascot (the Together section's
   * "the mascot has a violet glow behind it"). Implemented as a CSS
   * `::before` on a wrapping element (`.yui-mascot-glow` in src/styles/landing.css)
   * rather than an SVG `drop-shadow` filter — a filter clips hard at the
   * SVG's own viewBox edge and reads as a ring, not a soft glow.
   */
  glow?: boolean;
}

/**
 * Decorative by default (`aria-hidden`) — every section that uses it also
 * carries the meaning in real text, per the issue's accessibility note
 * ("decorative mocks aria-hidden with the meaning carried by text").
 */
export function YuiMascot({
  variant = "open",
  size = 56,
  className,
  glow = false,
}: YuiMascotProps) {
  const svg = (
    <svg
      viewBox="-10 -10 208 203"
      height={size}
      width={size * (208 / 203)}
      className={glow ? undefined : className}
      aria-hidden="true"
      data-variant={variant}
      style={{ filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.5))" }}
    >
      <path d={BLOB} fill="#1a1a1f" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
      {variant === "closed" ? (
        <>
          <rect x="44.4" y="113.6" width="25" height="6" rx="3" fill="#f2f2f4" />
          <rect x="104.4" y="113.6" width="25" height="6" rx="3" fill="#f2f2f4" />
        </>
      ) : (
        <>
          <ellipse cx="56.9" cy="116.6" rx="13.5" ry="22" fill="#f2f2f4" />
          <ellipse cx="116.9" cy="116.6" rx="13.5" ry="22" fill="#f2f2f4" />
        </>
      )}
      {variant === "sparks" ? (
        <g stroke="#00ff85" strokeWidth="10" strokeLinecap="round" fill="none">
          <path d="M139 27.5L149.5 6" />
          <path d="M160 48.5L181.5 37.5" />
        </g>
      ) : null}
    </svg>
  );

  if (!glow) return svg;

  return (
    <span className={`yui-mascot-glow inline-flex ${className ?? ""}`} aria-hidden="true">
      {svg}
    </span>
  );
}

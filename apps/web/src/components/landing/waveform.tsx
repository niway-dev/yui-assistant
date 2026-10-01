/**
 * A row of thin animated bars standing in for a live audio waveform
 * (issue #86's LISTEN mock and the hero's mini widget pill).
 *
 * Heights come from a fixed, deterministic pattern (two combined sine
 * waves, not `Math.random()`) so prerendered server output and the
 * client's first paint match exactly — a random pattern would mismatch
 * on hydration and either flash or trigger a hydration warning.
 */
export function Waveform({
  colorClass,
  bars = 40,
  barWidth = 2,
  gap = 2,
  minHeight = 4,
  maxHeight = 20,
  className,
}: {
  colorClass: string;
  bars?: number;
  barWidth?: number;
  gap?: number;
  minHeight?: number;
  maxHeight?: number;
  className?: string;
}) {
  const heights = Array.from({ length: bars }, (_, i) => {
    const wave =
      Math.sin(i * 0.7) * 0.5 + Math.sin(i * 1.9 + 1) * 0.3 + Math.sin(i * 0.35 + 2) * 0.2;
    return minHeight + ((wave + 1) / 2) * (maxHeight - minHeight);
  });

  return (
    <div
      aria-hidden="true"
      className={`flex items-center ${className ?? ""}`}
      style={{ gap, height: maxHeight }}
    >
      {heights.map((h, i) => (
        <span
          key={i}
          className={`yui-waveform-bar rounded-full ${colorClass}`}
          style={{ width: barWidth, height: h, animationDelay: `${(i % 8) * 90}ms` }}
        />
      ))}
    </div>
  );
}

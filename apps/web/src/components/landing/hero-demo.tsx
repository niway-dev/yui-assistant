import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useLanding } from "./copy";
import { YuiMascot } from "./yui-mascot";

type Phase = "listening" | "thinking" | "answered";

/** Decorative level meters for the two audio sides (static, aria-hidden). */
const YOU_BARS = [9, 14, 6, 12, 8, 13];
const THEM_BARS = [7, 12, 14, 6, 11, 9];

/**
 * The hero's illustrative Ask Yui panel: a heard question, the request, and
 * an answer with its sources. It plays listening → thinking → answered once
 * after hydration, and again on "Replay". The server-rendered markup (and a
 * visitor with reduced motion) gets the answered state directly, so the
 * prerendered page is complete without JavaScript. Nothing loops.
 */
export function HeroDemo() {
  const { copy } = useLanding();
  const d = copy.hero.demo;
  const [phase, setPhase] = useState<Phase>("answered");
  const timers = useRef<number[]>([]);

  const play = () => {
    timers.current.forEach(clearTimeout);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPhase("answered");
      return;
    }
    setPhase("listening");
    timers.current = [
      window.setTimeout(() => setPhase("thinking"), 1400),
      window.setTimeout(() => setPhase("answered"), 3200),
    ];
  };

  useEffect(() => {
    play();
    return () => timers.current.forEach(clearTimeout);
    // Play once on mount; `play` only reads refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = phase === "listening" ? d.listening : phase === "thinking" ? d.thinking : d.found;

  return (
    <figure className="y-demo" aria-label={d.label}>
      <div className="y-demo-bar">
        <span className="y-dot-live" aria-hidden="true" />
        <span className="y-demo-time" aria-hidden="true">
          24:41
        </span>
        <span className="y-demo-spacer" />
        <span className="y-ill-badge">{copy.illustrative}</span>
        <span className="y-demo-side y-tone-violet" aria-hidden="true">
          {d.you}
          <Meter heights={YOU_BARS} />
        </span>
        <span className="y-demo-side y-tone-call" aria-hidden="true">
          {d.them}
          <Meter heights={THEM_BARS} />
        </span>
      </div>

      <div className="y-demo-body">
        <div>
          <p className="y-scene-label">{d.heardLabel}</p>
          <p className="y-demo-heard">{d.heard}</p>
        </div>
        <div className="y-demo-ask">
          <span>{d.ask}</span>
          <span className="y-demo-ask-button" aria-hidden="true">
            <YuiMascot size={14} />
            {d.askButton}
          </span>
        </div>
        <div className="y-demo-answer" data-phase={phase} aria-live="polite">
          <p className="y-demo-status">
            {phase === "thinking" ? (
              <span className="y-demo-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            ) : null}
            {status}
          </p>
          {phase === "answered" ? (
            <>
              <p className="y-demo-text">{d.answer}</p>
              <ul className="y-demo-sources">
                <li>{d.source1}</li>
                <li>{d.source2}</li>
                <li>{d.source3}</li>
              </ul>
            </>
          ) : null}
        </div>
      </div>

      <div className="y-demo-foot">
        <button type="button" className="y-demo-replay" onClick={play}>
          <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
          {d.replay}
        </button>
      </div>
    </figure>
  );
}

function Meter({ heights }: { heights: number[] }) {
  return (
    <span className="y-meter">
      {heights.map((height, i) => (
        <i key={i} style={{ height }} />
      ))}
    </span>
  );
}

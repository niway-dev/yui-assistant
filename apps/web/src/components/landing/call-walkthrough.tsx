import { useEffect, useId, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { useLanding } from "./copy";
import { YuiMascot } from "./yui-mascot";

const STEP_COUNT = 4;
/** One beat lasts STEP_MS; the progress bar advances every TICK_MS. */
const STEP_MS = 3600;
const TICK_MS = 90;

/** Decorative level meters (deterministic, so server and client agree). */
const meter = (seed: number) =>
  Array.from({ length: 30 }, (_, i) => Math.round(5 + 9 * Math.abs(Math.sin(i * 1.7 + seed))));
const ME_BARS = meter(2);
const THEM_BARS = meter(7);

/**
 * "Four beats, every call": listen → ask → answer → screenshot, beside an
 * illustrative Yui panel that shows each beat. When the block first scrolls
 * into view it plays through the four beats once and stops on the last;
 * choosing a beat stops it there. Nothing loops (landing.css, "Motion"), and
 * with reduced motion it never plays on its own. The server-rendered markup
 * shows the first beat.
 */
export function CallWalkthrough() {
  const { copy } = useLanding();
  const w = copy.walkthrough;
  const baseId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState({ step: 0, progress: 0 });
  const beatRef = useRef(beat);
  const [playing, setPlaying] = useState(false);
  const { step, progress } = beat;

  const show = (next: { step: number; progress: number }) => {
    beatRef.current = next;
    setBeat(next);
  };

  // Start once, the first time the block is mostly on screen.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPlaying(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const b = beatRef.current;
      if (b.progress < 100) {
        show({ step: b.step, progress: Math.min(100, b.progress + (100 * TICK_MS) / STEP_MS) });
      } else if (b.step < STEP_COUNT - 1) {
        show({ step: b.step + 1, progress: 0 });
      } else {
        window.clearInterval(timer);
        setPlaying(false);
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing]);

  const choose = (k: number) => {
    setPlaying(false);
    show({ step: k, progress: 100 });
  };

  const steps = [
    { title: w.step1Title, body: w.step1Body },
    { title: w.step2Title, body: w.step2Body },
    { title: w.step3Title, body: w.step3Body },
    { title: w.step4Title, body: w.step4Body },
  ];
  const status = [
    { label: w.listening, tone: "call" },
    { label: w.ready, tone: "neutral" },
    { label: w.answered, tone: "found" },
    { label: w.screenshotSent, tone: "screen" },
  ][step];
  const listening = step === 0;
  const askText = step === 1 ? w.askQuestion : step === 3 ? w.askScreen : null;

  return (
    <div ref={rootRef} className="y-walk">
      <div>
        <p className="y-eyebrow y-tone-violet">{w.eyebrow}</p>
        <h3 id={`${baseId}-title`} className="y-walk-title">
          {w.headline}
        </h3>
        <ol className="y-walk-steps" aria-labelledby={`${baseId}-title`}>
          {steps.map((s, k) => {
            const on = k === step;
            return (
              <li key={s.title}>
                <button
                  type="button"
                  className="y-walk-step"
                  aria-current={on ? "step" : undefined}
                  aria-expanded={on}
                  onClick={() => choose(k)}
                >
                  <span className="y-walk-num" aria-hidden="true">
                    {k + 1}
                  </span>
                  <span className="y-walk-step-title">{s.title}</span>
                </button>
                {on ? (
                  <div className="y-walk-step-detail">
                    <p>{s.body}</p>
                    <span className="y-walk-progress" aria-hidden="true">
                      <i style={{ width: `${progress}%` }} />
                    </span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      <figure className="y-walk-panel" aria-label={w.panelLabel} data-step={step}>
        <div className="y-walk-panel-head">
          <YuiMascot size={22} />
          <span>Yui</span>
          <span className="y-demo-spacer" />
          <span className="y-ill-badge">{copy.illustrative}</span>
          <span className={`y-walk-status y-tone-${status.tone}`} aria-live="polite">
            <i aria-hidden="true" />
            {status.label}
          </span>
        </div>
        <div className="y-walk-panel-body">
          <div className="y-walk-meters" data-live={playing && listening} aria-hidden="true">
            <span className="y-walk-meter y-tone-violet">
              <b>{w.you}</b>
              <span>
                {ME_BARS.map((h, i) => (
                  <i key={i} style={{ height: h, animationDelay: `${(i * 0.07).toFixed(2)}s` }} />
                ))}
              </span>
            </span>
            <span className="y-walk-meter y-tone-call">
              <b>{w.them}</b>
              <span>
                {THEM_BARS.map((h, i) => (
                  <i key={i} style={{ height: h, animationDelay: `${(i * 0.07).toFixed(2)}s` }} />
                ))}
              </span>
            </span>
          </div>
          <div className="y-walk-lines" data-dim={!listening}>
            <p>
              <b className="y-tone-call">{w.them}</b>
              {w.line1}
            </p>
            <p>
              <b className="y-tone-violet">{w.you}</b>
              {w.line2}
            </p>
          </div>
          {step === 3 ? (
            <div className="y-walk-capture">
              <span className="y-walk-chart" aria-hidden="true">
                <i style={{ height: "30%" }} />
                <i style={{ height: "42%" }} />
                <i style={{ height: "90%" }} data-hi="true" />
                <i style={{ height: "36%" }} />
              </span>
              <span>
                <b>
                  <Camera size={13} strokeWidth={1.75} aria-hidden="true" />
                  {w.captureTitle}
                </b>
                <span>{w.captureBody}</span>
              </span>
            </div>
          ) : null}
          <span className="y-demo-spacer" />
          {step >= 2 ? (
            <div className="y-walk-answer">
              <p className="y-scene-label y-scene-label--yui">{w.answerLabel}</p>
              <p>{step === 3 ? w.screenAnswer : w.answer}</p>
              <ul className="y-demo-sources">
                {step === 3 ? (
                  <li>{w.sourceScreen}</li>
                ) : (
                  <>
                    <li>{w.sourceCall}</li>
                    <li>{w.sourceProfile}</li>
                  </>
                )}
              </ul>
            </div>
          ) : null}
          <div className="y-walk-ask" data-active={step === 1}>
            <span data-filled={askText !== null}>{askText ?? w.askPlaceholder}</span>
            <span className="y-walk-ask-screen">
              <Camera size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">{w.screenButton}</span>
            </span>
            <span className="y-walk-ask-button">{w.askButton}</span>
          </div>
        </div>
      </figure>
    </div>
  );
}

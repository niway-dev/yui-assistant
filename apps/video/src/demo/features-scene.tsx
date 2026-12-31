import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { YuiMascot } from "@web/components/landing/yui-mascot";
import { Caption } from "../stage/caption";
import { STAGE } from "../stage/share-slider";
import { enter, linear, mix, ramp, sec } from "../theme";

/** Who can answer, as Settings > Answers offers it: three vendors with your key, or this Mac. */
const VENDORS = ["OpenAI", "Anthropic", "Gemini", "This Mac"] as const;
type Vendor = (typeof VENDORS)[number];

interface Beat {
  frames: number;
  /** The model is fixed for a call, so each beat is another call. */
  call: string;
  vendor: Vendor;
  caption: string;
  heard: string;
  question: string;
  answer: string;
  code?: readonly string[];
  /** Attaches the screen to the question. */
  capture?: boolean;
  screen: ReactNode;
}

/** The chart's figures; the third answer is read off them. */
const MONTHS = [
  { name: "Jan", small: 118, large: 92 },
  { name: "Feb", small: 120, large: 90 },
  { name: "Mar", small: 240, large: 91 },
] as const;

const BEATS: readonly Beat[] = [
  {
    frames: sec(3.5),
    call: "Acme renewal",
    vendor: "OpenAI",
    caption: "Ask anything. Pick the AI that answers.",
    heard: "“We’re 40 people now, and 20 more join in May.”",
    question: "What would they pay at $34 a seat?",
    answer: "60 seats × $34 = $2,040. That’s $520 more than the $1,520 they pay today.",
    screen: <Pricing />,
  },
  {
    frames: sec(3.8),
    call: "Billing sync",
    vendor: "Anthropic",
    caption: "Need code? Ask for it.",
    heard: "“Can we split the bill by team size?”",
    question: "Write that function",
    answer: "Each team pays its share of the seats:",
    code: [
      "const splitBill = (total, teams) => {",
      "  const seats = teams.reduce(",
      "    (sum, t) => sum + t.seats, 0);",
      "  return teams.map((t) =>",
      "    (total * t.seats) / seats);",
      "};",
    ],
    screen: <Editor />,
  },
  {
    frames: sec(4.7),
    call: "Growth weekly",
    vendor: "Gemini",
    caption: "Send your screen. It knows the call too.",
    heard: "“Did the March campaign for small teams work?”",
    question: "Answer with this chart",
    answer: "Yes. Small teams doubled in March, from 120 to 240 signups. Large teams stayed flat.",
    capture: true,
    screen: <Chart />,
  },
];

export const FEATURES_FRAMES = BEATS.reduce((total, beat) => total + beat.frames, 0);

/** Where the chart is on the shared screen, and where its picture lands in the question. */
const SHOT = { left: 34, top: 72, width: 208, height: 196 } as const;
const THUMB = { left: 497, top: 157, width: 50 } as const;

/** The first part of a text; the rest keeps its place, so nothing moves as words arrive. */
function Arriving({ text, progress }: { text: string; progress: number }) {
  const words = text.split(" ");
  const shown = Math.round(words.length * progress);
  return (
    <>
      {words.slice(0, shown).join(" ")}
      <span style={{ visibility: "hidden" }}> {words.slice(shown).join(" ")}</span>
    </>
  );
}

function Pricing() {
  return (
    <>
      <p className="y-call-doc-meta">Proposal · v3 · shared by you</p>
      <p className="y-call-doc-title">Pricing and terms</p>
      <div className="y-call-table" style={{ width: 200 }}>
        {[
          ["Plan", "Per seat"],
          ["Current · annual", "$38"],
          ["Renewal · 2-year", "$34"],
        ].map(([plan, price], row) => (
          <div
            key={plan}
            className={`y-call-row ${["y-call-row--head", "", "y-call-row--hi"][row]}`}
            style={{ gridTemplateColumns: "1.9fr 1fr" }}
          >
            <span>{plan}</span>
            <span>{price}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Editor() {
  const lines = [
    ["#7f8494", "// billing.ts"],
    ["#c3a6ff", "export interface Team {"],
    ["#e6e6ea", "  name: string;"],
    ["#e6e6ea", "  seats: number;"],
    ["#c3a6ff", "}"],
    ["", ""],
    ["#7f8494", "// TODO: one bill,"],
    ["#7f8494", "// split by team"],
  ];
  return (
    <div className="demo-editor">
      {lines.map(([color, text], index) => (
        <div key={index}>
          <i>{index + 1}</i>
          <span style={{ color }}>{text}</span>
        </div>
      ))}
    </div>
  );
}

function Chart() {
  return (
    <div className="demo-chart">
      <p>Signups by team size</p>
      <div className="demo-chart-bars">
        {MONTHS.map((month) => (
          <div key={month.name}>
            <div>
              <i style={{ height: month.small * 0.42, background: "#7a00ff" }}>
                <b>{month.small}</b>
              </i>
              <i style={{ height: month.large * 0.42, background: "#c9c9d2" }}>
                <b>{month.large}</b>
              </i>
            </div>
            <span>{month.name}</span>
          </div>
        ))}
      </div>
      <div className="demo-chart-key">
        <span style={{ background: "#7a00ff" }} /> Small teams
        <span style={{ background: "#c9c9d2" }} /> Large teams
      </div>
    </div>
  );
}

/** The screenshot: a frame closes on the chart, it flashes, and its picture goes to Yui. */
function Capture({ frame }: { frame: number }) {
  const T = { frame: 20, flash: 32, fly: 36, landed: 52 };
  if (frame < T.frame) return null;
  const close = ramp(frame, T.frame, T.flash);
  const flight = ramp(frame, T.fly, T.landed);
  const scale = mix(1, THUMB.width / SHOT.width, flight);
  const margin = (1 - close) * 14;
  return (
    <>
      {frame < T.landed && (
        <div
          style={{
            position: "absolute",
            left: SHOT.left - margin,
            top: SHOT.top - margin,
            width: SHOT.width + margin * 2,
            height: SHOT.height + margin * 2,
            border: "2px solid #ff1e8c",
            borderRadius: 10,
            opacity: close * (1 - flight),
            background: `rgba(255, 30, 140, ${0.35 * (ramp(frame, T.flash - 2, T.flash) - ramp(frame, T.flash, T.flash + 8))})`,
          }}
        />
      )}
      {frame >= T.fly && (
        <div
          style={{
            position: "absolute",
            left: mix(SHOT.left, THUMB.left, flight),
            top: mix(SHOT.top, THUMB.top, flight),
            width: SHOT.width,
            height: SHOT.height,
            overflow: "hidden",
            borderRadius: 10,
            outline: `${2 / scale}px solid #ff1e8c`,
            background: "#f7f7f8",
            color: "#111",
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
        >
          <div style={{ padding: 12 }}>
            <Chart />
          </div>
        </div>
      )}
    </>
  );
}

function Yui({ beat, frame }: { beat: Beat; frame: number }) {
  const asked = beat.capture ? 52 : 20;
  const answered = asked + 22;
  const answerFrames = beat.code ? 12 : 26;
  return (
    <div className="y-call-yui demo-yui" data-material="ghost">
      <div className="y-call-yui-head">
        <YuiMascot size={14} />
        <span>Yui</span>
        <span className="y-demo-spacer" />
        <span className="y-call-yui-mode">Answers · {beat.vendor}</span>
      </div>
      <div className="y-call-yui-body">
        <div>
          <p className="y-scene-label">Heard</p>
          <p className="y-call-yui-heard">
            <Arriving text={beat.heard} progress={0.3 + 0.7 * linear(frame, 0, 18)} />
          </p>
        </div>
        <div
          className="demo-question"
          style={{ opacity: enter(frame, beat.capture ? 36 : asked - 4) }}
        >
          <p className="y-scene-label">You ask</p>
          <p>
            {beat.question.slice(
              0,
              Math.round(beat.question.length * linear(frame, asked - 2, asked + 14)),
            )}
            &nbsp;
          </p>
        </div>
        <div className="y-call-yui-answer" style={{ opacity: enter(frame, answered - 3) }}>
          <p className="y-scene-label y-scene-label--yui">Yui</p>
          <p>
            <Arriving
              text={beat.answer}
              progress={0.1 + 0.9 * linear(frame, answered, answered + answerFrames)}
            />
          </p>
          {beat.code && (
            <pre className="demo-code">
              {beat.code.map((line, index) => (
                <div
                  key={line}
                  style={{ opacity: frame >= answered + answerFrames + index * 3 ? 1 : 0 }}
                >
                  {line}
                </div>
              ))}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

function CallWindow({ beat, frame }: { beat: Beat; frame: number }) {
  return (
    <div className="y-call">
      <div className="y-call-window">
        <div className="y-call-bar">
          <span className="y-traffic">
            <i />
            <i />
            <i />
          </span>
          <span className="y-call-title">{beat.call}</span>
          <span className="y-demo-spacer" />
          <span className="y-call-time">24:41</span>
        </div>
        <div className="y-call-body">
          <div className="y-call-doc" style={{ padding: 14 }}>
            {beat.screen}
          </div>
          <div className="y-call-tiles" style={{ width: "17%" }}>
            <div className="y-call-tile y-call-tile--speaking">
              <span className="y-call-avatar">MR</span>
              <span className="y-call-name">Marina</span>
            </div>
            <div className="y-call-tile">
              <span className="y-call-avatar">You</span>
              <span className="y-call-name">You</span>
            </div>
          </div>
        </div>
        <div className="y-call-controls">
          <i />
          <i />
          <i />
          <i className="y-call-end" />
        </div>
      </div>
      <Yui beat={beat} frame={frame} />
      {beat.capture && <Capture frame={frame} />}
    </div>
  );
}

/** What you can ask, and that the AI answering is the one you chose. */
export function FeaturesScene() {
  const frame = useCurrentFrame();
  let start = 0;
  const beats = BEATS.map((beat) => {
    const from = start;
    start += beat.frames;
    return { beat, from, to: start };
  });
  const current = beats.find(({ to }) => frame < to) ?? beats[beats.length - 1]!;
  const index = beats.indexOf(current);
  // The selection slides from the previous call's choice to this one's.
  const pick = index === 0 ? 0 : index - 1 + ramp(frame, current.from, current.from + 12);
  return (
    <AbsoluteFill
      style={{
        opacity: enter(frame, 0) * (1 - ramp(frame, FEATURES_FRAMES - 10, FEATURES_FRAMES)),
      }}
    >
      <div
        className="y-site compare"
        style={{
          position: "absolute",
          left: STAGE.left,
          top: STAGE.top,
          width: STAGE.width,
          minHeight: 0,
          overflow: "visible",
          background: "none",
          transform: `scale(${STAGE.scale})`,
          transformOrigin: "0 0",
        }}
      >
        <div className="y-segmented demo-vendors">
          <span className="demo-vendors-pick" style={{ left: `calc(3px + ${pick} * 96px)` }} />
          {VENDORS.map((vendor) => (
            <span key={vendor} className="y-segment">
              {vendor}
            </span>
          ))}
        </div>
        <div className="y-compare-stage">
          {beats.map(({ beat, from, to }) => {
            // A cut, not a fade: two calls drawn over each other cannot be read.
            if (frame < from || frame >= to) return null;
            return (
              <div key={beat.call} style={{ position: "absolute", inset: 0 }}>
                <CallWindow beat={beat} frame={frame - from} />
              </div>
            );
          })}
        </div>
      </div>
      {beats.map(({ beat, from, to }) => (
        <Caption key={beat.call} text={beat.caption} from={from + 4} to={to} />
      ))}
    </AbsoluteFill>
  );
}

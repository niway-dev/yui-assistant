import { AbsoluteFill, useCurrentFrame } from "remotion";
import { GeneralSection } from "@renderer/features/settings/general-section";
import type { SessionEvent } from "@shared/types";
import { CALL, EARLIER, HEARD, QUESTION } from "../call";
import { Caption, IllustrativeLabel } from "../stage/caption";
import { EndCard } from "../stage/end-card";
import { mixCamera, mixRect, Pane, type Camera, type Rect } from "../stage/pane";
import { useSettledFrame } from "../stage/settle";
import { SharedScreen } from "../stage/shared-screen";
import { Rail, ThreadPanel } from "../stage/surfaces";
import { YuiRuntime, type AskPhase } from "../stage/yui-runtime";
import { enter, FPS, linear, mix, ramp, sec, wordsUpTo } from "../theme";

/** The script, in frames. Every other number in this file is a position. */
const T = {
  split: sec(2.8),
  yuiIn: sec(3.8),
  close: sec(7),
  hear: sec(7.8),
  heard: sec(10),
  toComposer: sec(10.4),
  type: sec(11),
  asked: sec(12.8),
  answer: sec(13.6),
  answered: sec(15.4),
  back: sec(17.4),
  setting: sec(18.4),
  click: sec(19.9),
  settingOut: sec(20.8),
  yuiOnTheirs: sec(21.3),
  end: sec(24.4),
} as const;

export const INVISIBLE_FRAMES = sec(27.6);

const PANEL = { x: 848, y: 60, width: 460, height: 620 } as const;
const RAIL_WIDTH = 280;

const ALONE: Rect = { x: 285, y: 96, width: 1350, height: 760 };
const LEFT: Rect = { x: 60, y: 126, width: 885, height: 730 };
const RIGHT: Rect = { x: 975, y: 126, width: 885, height: 730 };
const LEFT_WIDE: Rect = { x: 60, y: 126, width: 1230, height: 730 };
const RIGHT_NARROW: Rect = { x: 1320, y: 126, width: 540, height: 730 };

const WHOLE: Camera = { x: 800, y: 450, zoom: 1350 / 1600 };
/** The opening shot leans in slowly, so the first seconds are not a still. */
const LEANED: Camera = { ...WHOLE, zoom: WHOLE.zoom * 1.05 };
const YUI: Camera = { x: 1224, y: 366, zoom: 1.14 };
/** Visible, the rail carries one more strip and is taller. */
const YUI_SOLID: Camera = { x: 1224, y: 402, zoom: 1.02 };
const THREAD: Camera = { x: PANEL.x + PANEL.width / 2, y: 322, zoom: 2.4 };
const COMPOSER: Camera = { ...THREAD, y: 545 };
const ANSWER: Camera = { ...THREAD, y: 338 };

/** The answer's opening is bold, so it arrives as one piece and never as bare asterisks. */
const [LEAD = "", REST = ""] = QUESTION.answer.split(/(?<=\*\*) /);

function threadAt(frame: number): SessionEvent[] {
  const events: SessionEvent[] = [...EARLIER];
  if (frame >= T.heard) {
    events.push({ kind: "speech", speaker: "them", t: HEARD.startedAt, text: HEARD.text });
  }
  if (frame >= T.asked) {
    const progress = linear(frame, T.answer, T.answered);
    events.push({
      kind: "ask",
      action: "ask",
      t: QUESTION.t,
      askId: QUESTION.askId,
      question: QUESTION.text,
      answer: frame < T.answer ? "" : `${LEAD} ${wordsUpTo(REST, progress)}`.trimEnd(),
    });
  }
  return events;
}

/** A voice's level: uneven like speech, and the same on every render. */
const voice = (frame: number, seed: number): number =>
  0.5 + 0.28 * Math.sin(frame * 0.71 + seed) + 0.2 * Math.sin(frame * 1.93 + seed * 2);

function cameraAt(frame: number): Camera {
  if (frame < T.close) {
    const opening = mixCamera(WHOLE, LEANED, linear(frame, 0, T.split + 28));
    return mixCamera(opening, YUI, ramp(frame, T.split, T.split + 28));
  }
  if (frame < T.toComposer) return mixCamera(YUI, THREAD, ramp(frame, T.close, T.close + 26));
  if (frame < T.asked) {
    return mixCamera(THREAD, COMPOSER, ramp(frame, T.toComposer, T.toComposer + 18));
  }
  if (frame < T.back) return mixCamera(COMPOSER, ANSWER, ramp(frame, T.asked, T.asked + 18));
  return mixCamera(ANSWER, theirCameraAt(frame), ramp(frame, T.back, T.back + 26));
}

/** The other side's view: it only steps back, behind the switch, to fit the taller rail. */
const theirCameraAt = (frame: number): Camera =>
  mixCamera(YUI, YUI_SOLID, ramp(frame, T.setting, T.click));

function Yui({
  events,
  arrival,
  frame,
}: {
  events: SessionEvent[];
  arrival: number;
  frame: number;
}) {
  return (
    <div style={{ opacity: arrival, transform: `translateX(${(1 - arrival) * 90}px)` }}>
      <div
        style={{
          position: "absolute",
          left: PANEL.x,
          top: PANEL.y,
          width: PANEL.width,
          height: PANEL.height,
        }}
      >
        <ThreadPanel events={events} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 1600 - RAIL_WIDTH,
          top: PANEL.y,
          width: RAIL_WIDTH,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Rail elapsedSeconds={CALL.openedAtSeconds + frame / FPS} />
      </div>
    </div>
  );
}

/** The switch as Settings draws it, and the click that turns it on. */
function ShareSetting({ frame }: { frame: number }) {
  const shown = enter(frame, T.setting) * (1 - ramp(frame, T.settingOut, T.settingOut + 10));
  if (frame < T.setting || shown <= 0) return null;
  const travel = ramp(frame, T.setting + 10, T.click - 5);
  const press = 1 - 0.15 * (ramp(frame, T.click - 4, T.click) - ramp(frame, T.click, T.click + 5));
  return (
    <AbsoluteFill style={{ background: `rgba(13, 11, 16, ${0.78 * shown})` }}>
      <div
        style={{
          position: "absolute",
          left: 960 - 330 * 2.3,
          top: 250,
          width: 660,
          transformOrigin: "0 0",
          transform: `scale(2.3) translateY(${(1 - enter(frame, T.setting)) * 20}px)`,
          opacity: shown,
        }}
      >
        <div
          className="share-setting"
          style={{ background: "#16171c", borderRadius: 14, boxShadow: "var(--ov-shadow)" }}
        >
          <GeneralSection onReplayOnboarding={() => {}} />
        </div>
        <svg
          viewBox="0 0 24 24"
          width={26}
          style={{
            position: "absolute",
            left: mix(470, 618, travel),
            top: mix(230, 38, travel),
            transformOrigin: "20% 10%",
            transform: `scale(${press})`,
          }}
        >
          <path
            d="M5 2.5 L5 19 L9.4 15.2 L12.2 21.4 L15 20.2 L12.2 14.2 L18 13.8 Z"
            fill="#111111"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </AbsoluteFill>
  );
}

/**
 * Yui is on your screen and not on the one you share, until you decide it
 * should be. Both views show the same screen from the same moment; the only
 * difference between them is whether Yui is drawn on it.
 */
export function YuiInvisible() {
  const frame = useCurrentFrame();
  const ready = useSettledFrame();
  if (!ready) return null;

  const visible = frame >= T.click;
  const hearing = frame >= T.hear && frame < T.heard;
  const ask: AskPhase = frame >= T.asked && frame < T.answered ? "answering" : "idle";
  const typing = frame >= T.type && frame < T.asked;
  const typedLength = Math.round(QUESTION.text.length * linear(frame, T.type, T.asked - 8));

  const split = ramp(frame, T.split, T.split + 28);
  const wide = ramp(frame, T.close, T.close + 26) - ramp(frame, T.back, T.back + 26);
  const leftRect = mixRect(mixRect(ALONE, LEFT, split), LEFT_WIDE, wide);
  const rightRect = mixRect(RIGHT, RIGHT_NARROW, wide);
  const ending = ramp(frame, T.end - 10, T.end + 4);
  const events = threadAt(frame);

  return (
    <AbsoluteFill
      style={{
        background: "var(--background)",
        color: "var(--foreground)",
        fontFamily: "var(--font-sans)",
      }}
    >
      <YuiRuntime
        visible={visible}
        ask={ask}
        micLevel={0.04}
        systemLevel={hearing ? voice(frame, 1) : 0.05}
        captions={
          hearing
            ? {
                system: {
                  sequence: 1,
                  startedAt: HEARD.startedAt,
                  text: wordsUpTo(HEARD.text, 0.1 + 0.9 * linear(frame, T.hear, T.heard - 6)),
                },
              }
            : {}
        }
        typed={typing ? QUESTION.text.slice(0, typedLength) : ""}
      >
        <AbsoluteFill style={{ opacity: 1 - ending }}>
          <Pane
            rect={leftRect}
            camera={cameraAt(frame)}
            label="Your Mac"
            labelOpacity={split}
            accent={frame >= T.split}
          >
            <SharedScreen>
              <Yui events={events} arrival={enter(frame, T.yuiIn)} frame={frame} />
            </SharedScreen>
          </Pane>
          <Pane
            rect={{ ...rightRect, x: rightRect.x + (1 - split) * 200 }}
            camera={theirCameraAt(frame)}
            label="What they see"
            opacity={split}
          >
            <SharedScreen>
              {frame >= T.yuiOnTheirs && (
                <Yui events={events} arrival={enter(frame, T.yuiOnTheirs)} frame={frame} />
              )}
            </SharedScreen>
          </Pane>
          <ShareSetting frame={frame} />
        </AbsoluteFill>
        <Caption text="You're sharing your screen." from={8} to={T.split + 6} />
        <Caption text="Yui is on yours. Not on theirs." from={T.yuiIn} to={T.close} />
        <Caption
          text="Yui listens and answers. Their view stays the same."
          from={T.close + 6}
          to={T.back}
        />
        <Caption text="Hidden by default. Visible when you want." from={T.back + 10} to={T.end} />
        <EndCard from={T.end} />
        <IllustrativeLabel />
      </YuiRuntime>
    </AbsoluteFill>
  );
}

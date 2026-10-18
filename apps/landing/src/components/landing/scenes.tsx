import type { ReactNode } from "react";
import { useLanding } from "./copy";
import { YuiMascot } from "./yui-mascot";

/**
 * The four illustrative scenes of the Home use-case selector (copy document
 * H2.1–H2.4), as plain HTML/CSS: what is happening, what you ask, and Yui's
 * answer. Every scene carries the "Illustrative example" badge; none is a
 * recording or observed model output. Each answer only uses facts the scene
 * itself shows (the pricing answer has matching notes, the recap has
 * matching conversation lines).
 */
export type ScenarioKey = "interviews" | "meetings" | "clients" | "screen";

export const SCENARIO_KEYS: readonly ScenarioKey[] = [
  "interviews",
  "meetings",
  "clients",
  "screen",
];

function SceneFrame({
  children,
  label,
  compact = false,
}: {
  children: ReactNode;
  label?: string;
  compact?: boolean;
}) {
  const { copy } = useLanding();
  return (
    <figure className={compact ? "y-scene y-scene--compact" : "y-scene"} aria-label={label}>
      <div className="y-scene-head">
        <span className="y-ill-badge">{copy.illustrative}</span>
        <span className="y-scene-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="y-scene-body">{children}</div>
    </figure>
  );
}

function SceneBlock({
  label,
  tone = "input",
  children,
}: {
  label: string;
  tone?: "input" | "notes";
  children: ReactNode;
}) {
  return (
    <div className={`y-scene-block y-scene-block--${tone}`}>
      <p className="y-scene-label">{label}</p>
      {children}
    </div>
  );
}

function Exchange({ request, response }: { request: string; response: ReactNode }) {
  const { copy } = useLanding();
  return (
    <>
      <div className="y-scene-ask">
        <p className="y-scene-label">{copy.useCases.requestLabel}</p>
        <p className="y-scene-request">{request}</p>
      </div>
      <div className="y-scene-answer">
        <p className="y-scene-label y-scene-label--yui">
          <YuiMascot size={16} />
          {copy.useCases.responseLabel}
        </p>
        {response}
      </div>
    </>
  );
}

export function MeetingsScene({ compact = false, label }: { compact?: boolean; label?: string }) {
  const { copy } = useLanding();
  const s = copy.useCases.meetings;
  return (
    <SceneFrame compact={compact} label={label}>
      <SceneBlock label={s.inputLabel}>
        <ul className="y-scene-lines">
          <li>{s.inputLine1}</li>
          <li>{s.inputLine2}</li>
        </ul>
      </SceneBlock>
      <Exchange
        request={s.request}
        response={
          <ul className="y-scene-recap">
            <li>{s.responseLine1}</li>
            <li>{s.responseLine2}</li>
            <li>{s.responseLine3}</li>
          </ul>
        }
      />
    </SceneFrame>
  );
}

function InterviewsScene() {
  const { copy } = useLanding();
  const s = copy.useCases.interviews;
  return (
    <SceneFrame>
      <SceneBlock label={s.inputLabel}>
        <p className="y-scene-quote">{s.input}</p>
      </SceneBlock>
      <Exchange request={s.request} response={<p className="y-scene-text">{s.response}</p>} />
    </SceneFrame>
  );
}

function ClientsScene() {
  const { copy } = useLanding();
  const s = copy.useCases.clients;
  return (
    <SceneFrame>
      <SceneBlock label={s.notesLabel} tone="notes">
        <p className="y-scene-note">{s.notes}</p>
      </SceneBlock>
      <SceneBlock label={s.inputLabel}>
        <p className="y-scene-quote">{s.input}</p>
      </SceneBlock>
      <Exchange request={s.request} response={<p className="y-scene-text">{s.response}</p>} />
    </SceneFrame>
  );
}

function ScreenScene() {
  const { copy } = useLanding();
  const s = copy.useCases.screen;
  const rows = [
    [s.row1Month, s.row1Value],
    [s.row2Month, s.row2Value],
    [s.row3Month, s.row3Value],
  ] as const;
  return (
    <SceneFrame>
      <div className="y-scene-block y-scene-block--capture">
        <table className="y-scene-table">
          <caption className="y-scene-label">{s.inputLabel}</caption>
          <thead>
            <tr>
              <th scope="col">{s.column1}</th>
              <th scope="col">{s.column2}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([month, value], i) => (
              <tr key={month} data-hot={i === 2 ? "true" : undefined}>
                <th scope="row">{month}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Exchange request={s.request} response={<p className="y-scene-text">{s.response}</p>} />
    </SceneFrame>
  );
}

export function ScenarioScene({ scenario }: { scenario: ScenarioKey }) {
  switch (scenario) {
    case "interviews":
      return <InterviewsScene />;
    case "meetings":
      return <MeetingsScene />;
    case "clients":
      return <ClientsScene />;
    case "screen":
      return <ScreenScene />;
  }
}

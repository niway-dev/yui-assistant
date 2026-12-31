import { Eye, Ghost } from "lucide-react";
import { useLanding, type LandingCopy } from "./copy";
import { YuiMascot } from "./yui-mascot";

export type ShareMode = "hidden" | "visible";

/**
 * One copy of the illustrative call, as seen from your Mac or by the others.
 * The product video in `apps/video` draws this same screen; `text` lets it
 * replace lines, so what Yui hears and answers can arrive over time.
 */
export function CallScreen({
  side,
  mode,
  text,
}: {
  side: "mine" | "theirs";
  mode: ShareMode;
  text?: Partial<LandingCopy["compare"]>;
}) {
  const { copy } = useLanding();
  const c = { ...copy.compare, ...text };
  const visible = mode === "visible";
  const showYui = side === "mine" || visible;

  return (
    // Both copies are decorative for assistive technology: the figure's label
    // describes the comparison, and reading the same call twice helps no one.
    <div className="y-call" data-side={side} data-yui={showYui} aria-hidden="true">
      <div className="y-call-window">
        <div className="y-call-bar">
          <span className="y-traffic" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="y-call-title">{c.callTitle}</span>
          <span className="y-demo-spacer" />
          <span className="y-call-chip" data-side={side}>
            {side === "mine" ? c.sharing : c.viewing}
          </span>
          <span className="y-call-time">24:41</span>
        </div>
        <div className="y-call-body">
          <div className="y-call-doc">
            <p className="y-call-doc-meta">{c.docMeta}</p>
            <p className="y-call-doc-title">{c.docTitle}</p>
            <div className="y-call-table" role="presentation">
              <div className="y-call-row y-call-row--head">
                <span>{c.colPlan}</span>
                <span>{c.colSeats}</span>
                <span>{c.colPrice}</span>
              </div>
              <div className="y-call-row">
                <span>{c.rowCurrent}</span>
                <span className="y-mono">40</span>
                <span className="y-mono">$38</span>
              </div>
              <div className="y-call-row y-call-row--hi">
                <span>{c.rowRenewal}</span>
                <span className="y-mono">40–60</span>
                <span className="y-mono">$34</span>
              </div>
            </div>
          </div>
          <div className="y-call-tiles">
            <div className="y-call-tile y-call-tile--speaking">
              <span className="y-call-avatar">MR</span>
              <span className="y-call-name">Marina</span>
            </div>
            <div className="y-call-tile">
              <span className="y-call-avatar">{c.you}</span>
              <span className="y-call-name">{c.you}</span>
            </div>
          </div>
        </div>
        <div className="y-call-controls" aria-hidden="true">
          <i />
          <i />
          <i />
          <i className="y-call-end" />
        </div>
      </div>

      {showYui ? (
        <div className="y-call-yui" data-material={visible ? "solid" : "ghost"}>
          {visible ? (
            <p className="y-call-yui-strip">
              <Eye size={12} strokeWidth={1.75} aria-hidden="true" />
              {c.visibleStrip}
            </p>
          ) : null}
          <div className="y-call-yui-head">
            <YuiMascot size={14} />
            <span>Yui</span>
            <span className="y-demo-spacer" />
            <span className="y-call-yui-mode" data-mode={mode}>
              {visible ? (
                <Eye size={11} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Ghost size={11} strokeWidth={1.75} aria-hidden="true" />
              )}
              {visible ? c.visible : c.hidden}
            </span>
          </div>
          <div className="y-call-yui-body">
            <div>
              <p className="y-scene-label">{c.heardLabel}</p>
              <p className="y-call-yui-heard">{c.heard}</p>
            </div>
            <div className="y-call-yui-answer">
              <p className="y-scene-label y-scene-label--yui">{c.answerLabel}</p>
              <p>{c.answer}</p>
            </div>
            <div className="y-call-yui-ask">
              <span>{c.askPlaceholder}</span>
              <span className="y-call-yui-button">{c.askButton}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

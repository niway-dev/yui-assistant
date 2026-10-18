import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Briefcase, Handshake, Info, Scan, Users } from "lucide-react";
import { useLanding } from "./copy";
import { SECTION, featuresHref } from "./site-links";
import { YuiMascot } from "./yui-mascot";

export type ScenarioKey = "meetings" | "interviews" | "clients" | "screen";

/**
 * Meetings comes first and is the default: Yui is positioned as a meeting
 * and productivity assistant, and the default scenario is the first thing a
 * payment provider's reviewer sees (pricing spec, "Polar eligibility").
 */
export const SCENARIO_KEYS: readonly ScenarioKey[] = [
  "meetings",
  "interviews",
  "clients",
  "screen",
];

const TAB_ICON = { meetings: Users, interviews: Briefcase, clients: Handshake, screen: Scan };
const TAB_TONE: Record<ScenarioKey, string> = {
  meetings: "call",
  interviews: "thinking",
  clients: "violet",
  screen: "screen",
};

/** Which Features category each scenario's detail link opens. */
const DETAIL_SECTION: Record<ScenarioKey, string> = {
  meetings: SECTION.conversation,
  interviews: SECTION.answers,
  clients: SECTION.preparation,
  screen: SECTION.screen,
};

/**
 * The use-case selector: WAI-ARIA tabs with automatic activation. Arrow
 * keys move focus and selection together, Home/End jump to the ends, focus
 * stays on the tab. Only the selected scenario's panel is mounted; all four
 * tab labels are in the server-rendered markup and the default panel is
 * complete without JavaScript. Every scene is an illustrative example, not
 * a recording or observed model output.
 */
export function UseCases() {
  const { locale, copy } = useLanding();
  const uc = copy.useCases;
  const [selected, setSelected] = useState<ScenarioKey>("meetings");
  const tabRefs = useRef<Record<ScenarioKey, HTMLButtonElement | null>>({
    meetings: null,
    interviews: null,
    clients: null,
    screen: null,
  });
  const baseId = useId();
  const tabId = (key: ScenarioKey) => `${baseId}-tab-${key}`;
  const panelId = `${baseId}-panel`;

  const select = (key: ScenarioKey, focus: boolean) => {
    setSelected(key);
    if (focus) tabRefs.current[key]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = SCENARIO_KEYS.indexOf(selected);
    const last = SCENARIO_KEYS.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = index === last ? 0 : index + 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = index === 0 ? last : index - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    select(SCENARIO_KEYS[next], true);
  };

  const s = uc[selected];
  const Icon = TAB_ICON[selected];

  return (
    <section id={SECTION.useCases} className="y-section y-uses" aria-labelledby={`${baseId}-title`}>
      <div className="y-copy--wide">
        <h2 id={`${baseId}-title`} className="y-h2">
          {uc.headline}
        </h2>
        <p className="y-body">{uc.intro}</p>
      </div>

      <div role="tablist" aria-label={uc.selectorLabel} className="y-tabs" onKeyDown={onKeyDown}>
        {SCENARIO_KEYS.map((key) => {
          const TabIcon = TAB_ICON[key];
          const isSelected = key === selected;
          return (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[key] = el;
              }}
              id={tabId(key)}
              type="button"
              role="tab"
              className="y-tab"
              data-scenario={key}
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => select(key, false)}
            >
              <TabIcon size={16} strokeWidth={1.75} aria-hidden="true" />
              {uc[key].tab}
            </button>
          );
        })}
      </div>

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabId(selected)}
        className="y-uses-panel"
        data-scenario={selected}
      >
        <div className="y-uses-head">
          <h3>{s.headline}</h3>
          <p className="y-body">{s.body}</p>
          <p className="y-tagline">{s.tagline}</p>
          <a className="y-text-link" href={featuresHref(locale, DETAIL_SECTION[selected])}>
            {s.detail}
            <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
          </a>
        </div>

        <figure className="y-scene">
          <div className="y-scene-head">
            <span className={`y-icon-tile y-tone-${TAB_TONE[selected]}`} aria-hidden="true">
              <Icon size={13} strokeWidth={1.75} />
            </span>
            <span className="y-scene-title">{s.tab}</span>
            <span className="y-ill-badge">{copy.illustrative}</span>
          </div>
          <div className="y-scene-body">
            <div className={`y-scene-block y-tone-${TAB_TONE[selected]}`}>
              <p className="y-scene-label">{s.inputLabel}</p>
              <p className="y-scene-quote">{s.input}</p>
            </div>
            <div className="y-scene-ask">
              <p className="y-scene-label">{uc.requestLabel}</p>
              <p className="y-scene-request">{s.request}</p>
            </div>
            <div className="y-scene-answer">
              <p className="y-scene-label y-scene-label--yui">
                <YuiMascot size={16} />
                {uc.responseLabel}
              </p>
              <p className="y-scene-text">{s.response}</p>
            </div>
          </div>
          {selected === "screen" ? (
            <p className="y-condition">
              <Info size={15} strokeWidth={1.75} aria-hidden="true" />
              {uc.screen.condition}
            </p>
          ) : null}
        </figure>
      </div>
    </section>
  );
}

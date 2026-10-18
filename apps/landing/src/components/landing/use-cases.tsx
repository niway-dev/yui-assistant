import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Briefcase, Check, Handshake, Info, Scan, Users } from "lucide-react";
import { LandingProvider, useLanding } from "./copy";
import type { Locale } from "@/lib/i18n";
import { SECTION, featuresHref } from "./site-links";
import { SCENARIO_KEYS, ScenarioScene, type ScenarioKey } from "./scenes";

const TAB_ICON = { interviews: Briefcase, meetings: Users, clients: Handshake, screen: Scan };

/** Which Features category each scenario's detail link opens (copy document). */
const DETAIL_SECTION: Record<ScenarioKey, string> = {
  interviews: SECTION.answers,
  meetings: SECTION.conversation,
  clients: SECTION.preparation,
  screen: SECTION.screen,
};

/**
 * H2 — the use-case selector (brief, "Scenario selector contract").
 *
 * WAI-ARIA tabs with automatic activation: arrow keys move focus and
 * selection together, Home/End jump to the ends, focus stays on the tab.
 * Only the selected scenario's panel is mounted; all four tab labels are in
 * the server-rendered markup and the default (`interviews`) panel is
 * complete without JavaScript.
 *
 * This is the landing's one hydrated island (`client:visible`): the tabs
 * need state, and a visitor who never scrolls to them downloads no React. Changing tabs only swaps static example
 * content — no request, timer or animation starts.
 */
function UseCasesPanel() {
  const { locale, copy } = useLanding();
  const uc = copy.useCases;
  const [selected, setSelected] = useState<ScenarioKey>("interviews");
  const tabRefs = useRef<Record<ScenarioKey, HTMLButtonElement | null>>({
    interviews: null,
    meetings: null,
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

  return (
    <section id={SECTION.useCases} className="y-section y-uses" aria-labelledby={`${baseId}-title`}>
      <div className="y-copy--wide">
        <p className="y-eyebrow y-tone-found">{uc.eyebrow}</p>
        <h2 id={`${baseId}-title`} className="y-h2">
          {uc.headline}
        </h2>
        <p className="y-body">{uc.intro}</p>
      </div>

      <div role="tablist" aria-label={uc.selectorLabel} className="y-tabs" onKeyDown={onKeyDown}>
        {SCENARIO_KEYS.map((key) => {
          const Icon = TAB_ICON[key];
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
              <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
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
        </div>

        <div className="y-uses-scene">
          <ScenarioScene scenario={selected} />
          {selected === "screen" ? (
            <p className="y-condition">
              <Info size={15} strokeWidth={1.75} aria-hidden="true" />
              {uc.screen.condition}
            </p>
          ) : null}
        </div>

        <ul className="y-benefits">
          {[s.benefit1, s.benefit2, s.benefit3].map((benefit) => (
            <li key={benefit}>
              <span className="y-check" aria-hidden="true">
                <Check size={16} strokeWidth={1.75} />
              </span>
              {benefit}
            </li>
          ))}
        </ul>

        <a
          className="y-text-link y-uses-link"
          href={featuresHref(locale, DETAIL_SECTION[selected])}
        >
          {s.detail}
          <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

/** The island's entry point: it carries its own copy context (see `withLocale`). */
export function UseCases({ locale }: { locale: Locale }) {
  return (
    <LandingProvider locale={locale}>
      <UseCasesPanel />
    </LandingProvider>
  );
}

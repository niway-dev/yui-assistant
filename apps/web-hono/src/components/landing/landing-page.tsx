import type { Locale } from "@invisible-assistant/i18n";
import { ArrowRight, Download } from "lucide-react";
import { ClosingCta } from "./closing-cta";
import { useLanding } from "./copy";
import { MeetingsScene } from "./scenes";
import { SiteShell } from "./site-shell";
import { SECTION, featuresHref, primaryAction } from "./site-links";
import { UseCases } from "./use-cases";
import { YuiMascot } from "./yui-mascot";

/**
 * Home (`/`, `/en`, `/es`): G0 → H1 hero → H2 use-case selector → H3 core
 * capabilities → H4 how it works → H5 processing and control → H6 closing
 * CTA → G1, per docs/specs/2026-10-15-yui-website-copy.md. The full
 * capability catalog lives on the Features page, which Home only links to.
 */
export function LandingPage({ locale, pathname }: { locale: Locale; pathname: string }) {
  return (
    <SiteShell locale={locale} page="home" pathname={pathname}>
      <Hero />
      <UseCases />
      <CoreFeatures />
      <HowItWorks />
      <YourData />
      <ClosingCta page="home" />
    </SiteShell>
  );
}

function Hero() {
  const { locale, copy } = useLanding();
  const h = copy.hero;
  const action = primaryAction(locale, copy);

  return (
    <section className="y-hero" aria-labelledby="hero-title">
      <div className="y-hero-copy">
        <p className="y-badge">
          <span className="y-dot-live" aria-hidden="true" />
          {h.eyebrow}
        </p>
        <h1 id="hero-title" className="y-h1">
          {h.headlineLead}
          <span className="y-accent">{h.headlineAccent}</span>
        </h1>
        <p className="y-hero-body">{h.body}</p>
        <div className="y-actions">
          <a className="y-btn y-btn--primary y-btn--lg" href={action.href}>
            {action.isDownload ? (
              <Download size={17} strokeWidth={1.75} aria-hidden="true" />
            ) : null}
            {action.label}
          </a>
          <a className="y-btn y-btn--outline y-btn--lg" href={featuresHref(locale)}>
            {h.secondary}
          </a>
        </div>
        <p className="y-fineprint">{h.note}</p>
      </div>

      <div className="y-hero-stage">
        {/* Decorative call window behind the scene: no text, no data. */}
        <div className="y-hero-window y-window" aria-hidden="true">
          <div className="y-window-bar">
            <i />
            <i />
            <i />
          </div>
          <div className="y-hero-tiles">
            <div className="y-tile y-tile--main">
              <span className="y-avatar y-avatar--them" />
            </div>
            <div className="y-tile">
              <span className="y-avatar y-avatar--you" />
            </div>
          </div>
        </div>
        <div className="y-hero-yui" aria-hidden="true">
          <YuiMascot size={46} glow />
        </div>
        <div className="y-hero-scene">
          <MeetingsScene compact label={h.sceneLabel} />
        </div>
      </div>
    </section>
  );
}

function CoreFeatures() {
  const { locale, copy } = useLanding();
  const c = copy.core;
  const cards = [
    { title: c.card1Title, body: c.card1Body, visual: <BarsVisual /> },
    { title: c.card2Title, body: c.card2Body, visual: <NotesVisual /> },
    { title: c.card3Title, body: c.card3Body, visual: <ChartVisual /> },
  ];

  return (
    <section id={SECTION.coreFeatures} className="y-section" aria-labelledby="core-title">
      <p className="y-eyebrow y-tone-violet">{c.eyebrow}</p>
      <h2 id="core-title" className="y-h2 y-h2--narrow">
        {c.headline}
      </h2>
      <ul className="y-core-grid">
        {cards.map((card) => (
          <li key={card.title} className="y-piece">
            <div className="y-piece-visual" aria-hidden="true">
              {card.visual}
            </div>
            <h3 className="y-piece-title">{card.title}</h3>
            <p className="y-piece-body">{card.body}</p>
          </li>
        ))}
      </ul>
      <a className="y-text-link y-core-link" href={featuresHref(locale)}>
        {c.link}
        <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
      </a>
    </section>
  );
}

/* Small schematics for the three core cards (decorative, aria-hidden). */
const BAR_HEIGHTS = [8, 18, 12, 24, 10, 20, 28, 14, 22, 9, 17, 26, 12, 19];

function BarsVisual() {
  return (
    <span className="y-bars">
      {BAR_HEIGHTS.map((height, i) => (
        <span key={i} className="y-bar" style={{ height }} />
      ))}
    </span>
  );
}

function NotesVisual() {
  return (
    <>
      <span className="y-file-chip y-file-chip--active">client-notes.md</span>
      <span className="y-file-chip">checklist.md</span>
    </>
  );
}

function ChartVisual() {
  return (
    <span className="y-mini-chart">
      <span style={{ height: "40%" }} />
      <span data-hot="true" style={{ height: "100%" }} />
      <span style={{ height: "55%" }} />
    </span>
  );
}

function HowItWorks() {
  const { copy } = useLanding();
  const h = copy.how;
  const steps = [
    { title: h.step1Title, body: h.step1Body },
    { title: h.step2Title, body: h.step2Body },
    { title: h.step3Title, body: h.step3Body },
  ];

  return (
    <section id={SECTION.howItWorks} className="y-section" aria-labelledby="how-title">
      <h2 id="how-title" className="y-h2">
        {h.headline}
      </h2>
      <ol className="y-steps">
        {steps.map((step, i) => (
          <li key={step.title}>
            <span className="y-step-number" aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function YourData() {
  const { locale, copy } = useLanding();
  const d = copy.data;
  return (
    <section id={SECTION.yourData} className="y-band" aria-labelledby="data-title">
      <h2 id="data-title" className="y-band-title">
        {d.headline}
      </h2>
      <div>
        <p className="y-band-body">{d.body}</p>
        <a className="y-text-link" href={featuresHref(locale, SECTION.modelsAndData)}>
          {d.link}
          <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

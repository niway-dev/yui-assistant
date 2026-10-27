import type { Locale } from "@invisible-assistant/i18n";
import {
  ArrowRight,
  AudioLines,
  Check,
  Cpu,
  Download,
  FileText,
  KeyRound,
  Play,
  Scan,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { ClosingCta } from "./closing-cta";
import { useLanding } from "./copy";
import { HeroDemo } from "./hero-demo";
import { Pricing } from "./pricing";
import { ShareCompare } from "./share-compare";
import { SiteShell } from "./site-shell";
import { SECTION, featuresHref, homeHref, primaryAction } from "./site-links";
import { UseCases } from "./use-cases";

/**
 * Home (`/`, `/en`, `/es`): hero → what you see vs what they see (with the
 * verified apps and the four-beat walkthrough) → use-case selector →
 * product (three things, one context) → how it works → your AI, your
 * choice → pricing → closing CTA, per the Claude Design file "Web 1 Home
 * v2". Pricing follows
 * docs/specs/2026-10-18-yui-pricing-design.md (ADR-0053). The full
 * capability catalog lives on the Features page, which Home links to.
 */
export function LandingPage({ locale, pathname }: { locale: Locale; pathname: string }) {
  return (
    <SiteShell locale={locale} page="home" pathname={pathname}>
      <Hero />
      <ShareCompare />
      <UseCases />
      <Product />
      <HowItWorks />
      <Privacy />
      <Pricing />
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
        <p className="y-eyebrow y-tone-violet">{h.eyebrow}</p>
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
          <a className="y-btn y-btn--outline y-btn--lg" href={homeHref(locale, SECTION.demo)}>
            <Play size={15} strokeWidth={1.75} aria-hidden="true" />
            {h.secondary}
          </a>
        </div>
        <p className="y-fineprint">{h.note}</p>
      </div>

      <div className="y-hero-stage">
        <HeroDemo />
      </div>
    </section>
  );
}

/** An icon on a rounded tile in one channel colour (`y-tone-*`). */
function IconTile({ icon: Icon, tone, size }: { icon: LucideIcon; tone: string; size: number }) {
  return (
    <span className={`y-icon-tile y-tone-${tone}`} style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.45)} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

function Product() {
  const { locale, copy } = useLanding();
  const p = copy.product;
  const cards = [
    { title: p.card1Title, body: p.card1Body, icon: AudioLines, tone: "call" },
    { title: p.card2Title, body: p.card2Body, icon: FileText, tone: "violet" },
    { title: p.card3Title, body: p.card3Body, icon: Scan, tone: "screen" },
  ];

  return (
    <section id={SECTION.product} className="y-section" aria-labelledby="product-title">
      <h2 id="product-title" className="y-h2 y-h2--narrow">
        {p.headlineLead} <span className="y-accent y-accent--inline">{p.headlineAccent}</span>
      </h2>
      <ul className="y-card-grid">
        {cards.map((card, i) => (
          <li key={card.title} className="y-card">
            <div className="y-card-head">
              <IconTile icon={card.icon} tone={card.tone} size={40} />
              <span className="y-card-number" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>
            <h3 className="y-card-title">{card.title}</h3>
            <p className="y-card-body">{card.body}</p>
          </li>
        ))}
      </ul>
      <a className="y-text-link y-section-link" href={featuresHref(locale)}>
        {p.link}
        <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
      </a>
    </section>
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

function Privacy() {
  const { locale, copy } = useLanding();
  const p = copy.privacy;
  const cards = [
    {
      name: p.localName,
      title: p.localTitle,
      body: p.localBody,
      key: p.localKey,
      icon: Cpu,
      tone: "found",
      soon: false,
    },
    {
      name: p.cloudName,
      title: p.cloudTitle,
      body: p.cloudBody,
      key: p.cloudKey,
      icon: ShieldCheck,
      tone: "violet",
      soon: true,
    },
    {
      name: p.byoName,
      title: p.byoTitle,
      body: p.byoBody,
      key: p.byoKey,
      icon: KeyRound,
      tone: "call",
      soon: false,
    },
  ];

  return (
    <section id={SECTION.privacy} className="y-section" aria-labelledby="privacy-title">
      <div className="y-copy--wide">
        <h2 id="privacy-title" className="y-h2">
          {p.headlineLead} <span className="y-accent y-accent--inline">{p.headlineAccent}</span>
        </h2>
        <p className="y-body">{p.body}</p>
      </div>
      <ul className="y-card-grid">
        {cards.map((card) => (
          <li key={card.name} className="y-card y-card--choice">
            <div className="y-card-head">
              <IconTile icon={card.icon} tone={card.tone} size={30} />
              <span className="y-card-name">{card.name}</span>
              {card.soon ? <span className="y-soon">{p.comingSoon}</span> : null}
            </div>
            <h3 className="y-card-title y-card-title--lg">{card.title}</h3>
            <p className="y-card-body">{card.body}</p>
            <p className="y-card-key">
              <Check size={13} strokeWidth={2} aria-hidden="true" />
              {card.key}
            </p>
          </li>
        ))}
      </ul>
      <p className="y-note">
        <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
        <span>
          {p.note}{" "}
          <a className="y-text-link" href={featuresHref(locale, SECTION.modelsAndData)}>
            {p.link}
            <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
          </a>
        </span>
      </p>
    </section>
  );
}

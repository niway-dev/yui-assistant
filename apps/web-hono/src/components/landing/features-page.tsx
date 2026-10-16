import type { Locale } from "@invisible-assistant/i18n";
import {
  Archive,
  ArrowDown,
  ArrowUpDown,
  AudioLines,
  Cloud,
  CodeXml,
  Cpu,
  FileText,
  HardDrive,
  Info,
  Keyboard,
  Layers,
  Lightbulb,
  ListChecks,
  Mail,
  MessageCircleQuestionMark,
  MessageSquareText,
  Mic,
  NotebookText,
  PanelRight,
  Pause,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Table2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { ClosingCta } from "./closing-cta";
import { useLanding, type LandingCopy } from "./copy";
import { SiteShell } from "./site-shell";
import { SECTION } from "./site-links";

/**
 * Features (`/features`, `/en/features`, `/es/features`): G0 → F0 hero → F1
 * category index → F2–F7 six categories (24 capability cards) → F8 FAQ →
 * F9 closing CTA → G1, per docs/specs/2026-10-15-yui-website-copy.md.
 *
 * Every card's condition is rendered visibly under its body, never in a
 * tooltip, and the FAQ uses native `<details>` so its answers are in the
 * prerendered document.
 */
export function FeaturesPage({ locale, pathname }: { locale: Locale; pathname: string }) {
  return (
    <SiteShell locale={locale} page="features" pathname={pathname}>
      <FeaturesIntro />
      <CategoryIndex />
      {CATEGORIES.map((category) => (
        <Category key={category.id} category={category} />
      ))}
      <Faq />
      <ClosingCta page="features" />
    </SiteShell>
  );
}

type Features = LandingCopy["features"];
type CategoryKey = "conversation" | "answers" | "screen" | "preparation" | "desktop" | "models";

interface CardSpec {
  icon: LucideIcon;
  title: (f: Features) => string;
  body: (f: Features) => string;
  condition?: (f: Features) => string;
}

interface CategorySpec {
  key: CategoryKey;
  id: string;
  tone: string;
  indexLabel: (f: Features) => string;
  cards: CardSpec[];
}

/* The catalog's structure (which cards, in which order, with which visible
   condition); all visible text comes from the copy catalog. */
const CATEGORIES: CategorySpec[] = [
  {
    key: "conversation",
    id: SECTION.conversation,
    tone: "call",
    indexLabel: (f) => f.indexConversation,
    cards: [
      {
        icon: AudioLines,
        title: (f) => f.conversation.c01Title,
        body: (f) => f.conversation.c01Body,
        condition: (f) => f.conversation.c01Condition,
      },
      {
        icon: MessageCircleQuestionMark,
        title: (f) => f.conversation.c02Title,
        body: (f) => f.conversation.c02Body,
      },
      {
        icon: NotebookText,
        title: (f) => f.conversation.c03Title,
        body: (f) => f.conversation.c03Body,
      },
      { icon: Pause, title: (f) => f.conversation.c04Title, body: (f) => f.conversation.c04Body },
    ],
  },
  {
    key: "answers",
    id: SECTION.answers,
    tone: "violet",
    indexLabel: (f) => f.indexAnswers,
    cards: [
      { icon: Sparkles, title: (f) => f.answers.c05Title, body: (f) => f.answers.c05Body },
      { icon: Lightbulb, title: (f) => f.answers.c06Title, body: (f) => f.answers.c06Body },
      { icon: MessageSquareText, title: (f) => f.answers.c07Title, body: (f) => f.answers.c07Body },
      {
        icon: Layers,
        title: (f) => f.answers.c08Title,
        body: (f) => f.answers.c08Body,
        condition: (f) => f.answers.c08Condition,
      },
    ],
  },
  {
    key: "screen",
    id: SECTION.screen,
    tone: "screen",
    indexLabel: (f) => f.indexScreen,
    cards: [
      { icon: Scan, title: (f) => f.screen.c09Title, body: (f) => f.screen.c09Body },
      {
        icon: Table2,
        title: (f) => f.screen.c10Title,
        body: (f) => f.screen.c10Body,
        condition: (f) => f.screen.c10Condition,
      },
      {
        icon: CodeXml,
        title: (f) => f.screen.c11Title,
        body: (f) => f.screen.c11Body,
        condition: (f) => f.screen.c11Condition,
      },
      { icon: Mail, title: (f) => f.screen.c12Title, body: (f) => f.screen.c12Body },
    ],
  },
  {
    key: "preparation",
    id: SECTION.preparation,
    tone: "thinking",
    indexLabel: (f) => f.indexPreparation,
    cards: [
      { icon: UserRound, title: (f) => f.preparation.c13Title, body: (f) => f.preparation.c13Body },
      {
        icon: FileText,
        title: (f) => f.preparation.c14Title,
        body: (f) => f.preparation.c14Body,
        condition: (f) => f.preparation.c14Condition,
      },
      {
        icon: SlidersHorizontal,
        title: (f) => f.preparation.c15Title,
        body: (f) => f.preparation.c15Body,
      },
      {
        icon: ListChecks,
        title: (f) => f.preparation.c16Title,
        body: (f) => f.preparation.c16Body,
      },
    ],
  },
  {
    key: "desktop",
    id: SECTION.desktop,
    tone: "found",
    indexLabel: (f) => f.indexDesktop,
    cards: [
      { icon: PanelRight, title: (f) => f.desktop.c17Title, body: (f) => f.desktop.c17Body },
      { icon: Keyboard, title: (f) => f.desktop.c18Title, body: (f) => f.desktop.c18Body },
      { icon: ArrowUpDown, title: (f) => f.desktop.c19Title, body: (f) => f.desktop.c19Body },
      { icon: Archive, title: (f) => f.desktop.c20Title, body: (f) => f.desktop.c20Body },
    ],
  },
  {
    key: "models",
    id: SECTION.modelsAndData,
    tone: "neutral",
    indexLabel: (f) => f.indexModels,
    cards: [
      {
        icon: Mic,
        title: (f) => f.models.c21Title,
        body: (f) => f.models.c21Body,
        condition: (f) => f.models.c21Condition,
      },
      {
        icon: Cpu,
        title: (f) => f.models.c22Title,
        body: (f) => f.models.c22Body,
        condition: (f) => f.models.c22Condition,
      },
      {
        icon: Cloud,
        title: (f) => f.models.c23Title,
        body: (f) => f.models.c23Body,
        condition: (f) => f.models.c23Condition,
      },
      { icon: HardDrive, title: (f) => f.models.c24Title, body: (f) => f.models.c24Body },
    ],
  },
];

function FeaturesIntro() {
  const { copy } = useLanding();
  const f = copy.features;
  return (
    <section className="y-features-intro" aria-labelledby="features-title">
      <p className="y-eyebrow y-tone-violet">{f.eyebrow}</p>
      <h1 id="features-title" className="y-h1 y-h1--features">
        {f.headline}
      </h1>
      <p className="y-body">{f.body}</p>
      <div className="y-actions y-actions--center">
        <a className="y-btn y-btn--primary y-btn--lg" href={`#${SECTION.featureIndex}`}>
          <ArrowDown size={17} strokeWidth={1.75} aria-hidden="true" />
          {f.primary}
        </a>
      </div>
    </section>
  );
}

function CategoryIndex() {
  const { copy } = useLanding();
  const f = copy.features;
  return (
    <nav id={SECTION.featureIndex} className="y-index" aria-label={f.indexLabel}>
      <ul>
        {CATEGORIES.map((category) => (
          <li key={category.id}>
            <a href={`#${category.id}`} className={`y-index-link y-tone-${category.tone}`}>
              <span className="y-index-dot" aria-hidden="true" />
              {category.indexLabel(f)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Category({ category }: { category: CategorySpec }) {
  const { copy } = useLanding();
  const f = copy.features;
  const section = f[category.key];
  const titleId = `${category.id}-title`;

  return (
    <section id={category.id} className="y-category" aria-labelledby={titleId}>
      <div className="y-category-head">
        <p className={`y-eyebrow y-tone-${category.tone}`}>{category.indexLabel(f)}</p>
        <h2 id={titleId} className="y-h2 y-h2--category">
          {section.headline}
        </h2>
        <p className="y-body">{section.intro}</p>
        {"condition" in section ? (
          <p className="y-condition y-condition--section">
            <Info size={15} strokeWidth={1.75} aria-hidden="true" />
            {section.condition}
          </p>
        ) : null}
      </div>
      <ul className="y-feature-grid">
        {category.cards.map((card) => {
          const Icon = card.icon;
          const title = card.title(f);
          return (
            <li key={title} className="y-feature-card">
              <span className={`y-feature-icon y-tone-${category.tone}`} aria-hidden="true">
                <Icon size={18} strokeWidth={1.75} />
              </span>
              <h3>{title}</h3>
              <p>{card.body(f)}</p>
              {card.condition ? (
                <p className="y-condition">
                  <Info size={14} strokeWidth={1.75} aria-hidden="true" />
                  {card.condition(f)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {category.key === "models" ? (
        <div className="y-explainer">
          <h3>{f.models.explanationTitle}</h3>
          <p>{f.models.explanationBody}</p>
        </div>
      ) : null}
    </section>
  );
}

const FAQ_KEYS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function Faq() {
  const { copy } = useLanding();
  const faq = copy.features.faq;
  return (
    <section id={SECTION.questions} className="y-category y-faq" aria-labelledby="faq-title">
      <h2 id="faq-title" className="y-h2 y-h2--category">
        {faq.headline}
      </h2>
      <div className="y-faq-list">
        {FAQ_KEYS.map((n) => (
          <details key={n} className="y-faq-item">
            <summary>{faq[`q${n}`]}</summary>
            <p>{faq[`a${n}`]}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

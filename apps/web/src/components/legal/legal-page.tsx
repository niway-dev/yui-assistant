import type { ReactNode } from "react";
import { YuiMascot } from "@/components/landing/yui-mascot";
import {
  LEGAL_FACT_LABELS,
  LEGAL_FACTS,
  LEGAL_VERSION_DATE,
  legalFactsConfirmed,
  PRIVACY_PATH,
  TERMS_PATH,
  type LegalFact,
} from "./legal-facts";

/**
 * One fact from `LEGAL_FACTS`, or a visible "To be confirmed" marker when the owner has not
 * confirmed it yet. Never a guessed value.
 */
export function Fact({ name }: { name: LegalFact }) {
  const value = LEGAL_FACTS[name];
  if (value) {
    return name === "contactEmail" ? <a href={`mailto:${value}`}>{value}</a> : <>{value}</>;
  }
  return <mark className="y-legal-todo">[To be confirmed: {LEGAL_FACT_LABELS[name]}]</mark>;
}

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="y-legal-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/**
 * Shared frame for `/terms` and `/privacy`: brand link, title, version date, a draft notice while
 * any legal fact is unconfirmed, the document, and links between the two documents.
 */
export function LegalPage({
  title,
  summary,
  children,
}: {
  title: string;
  /** One or two sentences under the title: the short version of the document. */
  summary: ReactNode;
  children: ReactNode;
}) {
  const draft = !legalFactsConfirmed();
  return (
    <div className="y-site y-legal">
      <div className="y-backdrop" aria-hidden="true" />

      <header className="y-account-top">
        <a className="y-brand" href="/" aria-label="Yui home">
          <YuiMascot size={24} />
          <span aria-hidden="true">Yui</span>
        </a>
        <a className="y-account-toplink" href="/login">
          Sign in
        </a>
      </header>

      <main className="y-legal-main">
        <article className="y-legal-article">
          <h1 className="y-legal-title">{title}</h1>
          <p className="y-legal-meta">Last updated {LEGAL_VERSION_DATE}</p>
          {draft ? (
            <p className="y-legal-draft" role="note">
              Draft: some details below are still being confirmed and are marked “To be confirmed”.
              This version is not yet in effect.
            </p>
          ) : null}
          <div className="y-legal-summary">{summary}</div>
          {children}
        </article>
      </main>

      <footer className="y-legal-foot">
        <nav aria-label="Legal">
          <a href={TERMS_PATH}>Terms of Service</a>
          <a href={PRIVACY_PATH}>Privacy Policy</a>
          <a href="/">Home</a>
        </nav>
      </footer>
    </div>
  );
}

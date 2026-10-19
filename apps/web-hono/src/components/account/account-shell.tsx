import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { YuiMascot } from "@/components/landing/yui-mascot";
import type { IntroCopy } from "./copy";

/**
 * The frame every account page shares: backdrop, top bar, the intro column on the left, the card
 * on the right and the footer. `/login` and `/auth/desktop` both render through it, so they cannot
 * drift apart in look.
 */
export function AccountShell({ intro, children }: { intro: IntroCopy; children: ReactNode }) {
  return (
    <div className="y-site y-account">
      <div className="y-backdrop" aria-hidden="true" />
      <div className="y-glow" aria-hidden="true" />
      <div className="y-dots" aria-hidden="true" />

      <header className="y-account-top">
        <a className="y-brand" href="/" aria-label="Yui home">
          <YuiMascot size={24} />
          <span aria-hidden="true">Yui</span>
        </a>
        <a className="y-account-toplink" href="/#pricing">
          Pricing
        </a>
      </header>

      <main className="y-account-grid">
        <section className="y-account-intro">
          <div className="y-account-eyebrow">{intro.eyebrow}</div>
          <h1 className="y-account-title">
            {intro.title}
            <span className="y-account-title-italic">{intro.titleItalic}</span>
          </h1>
          <p className="y-account-lead">{intro.lead}</p>
          {intro.points.length > 0 ? (
            <ul className="y-account-points">
              {intro.points.map((point) => (
                <li key={point}>
                  <Check size={14} aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="y-account-card" aria-label="Account">
          {children}
        </section>
      </main>

      <footer className="y-account-foot">
        Yui for macOS · Transcription runs on your Mac in every plan
      </footer>
    </div>
  );
}

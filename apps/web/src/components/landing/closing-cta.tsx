import { Download } from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import type { SitePage } from "@/lib/locale-routing";
import { useLanding } from "./copy";
import { ACCOUNT_SIGN_UP_HREF, SECTION, homeHref } from "./site-links";
import { YuiMascot } from "./yui-mascot";

/**
 * Closing call to action shared by Home (H6) and Features (F9), in the one
 * site-wide availability state (`DOWNLOAD_URL`).
 *
 * Without a verified build it says so. Home leads to account creation, which
 * the app itself does not require (ADR-0093); Features points back to Home's
 * scenarios rather than to itself.
 */
export function ClosingCta({ page }: { page: SitePage }) {
  const { locale, copy } = useLanding();
  const c = copy.closing;
  const titleId = `${SECTION.getYui}-title`;

  if (DOWNLOAD_URL !== null) {
    return (
      <section id={SECTION.getYui} className="y-closing" aria-labelledby={titleId}>
        <div className="y-closing-yui">
          <YuiMascot size={84} glow />
        </div>
        <h2 id={titleId}>{c.releaseHeadline}</h2>
        <p className="y-closing-body">{c.releaseBody}</p>
        <div className="y-closing-actions">
          <a className="y-btn y-btn--primary y-btn--xl" href={DOWNLOAD_URL}>
            <Download size={18} strokeWidth={1.75} aria-hidden="true" />
            {c.releasePrimary}
          </a>
          <a className="y-btn y-btn--outline y-btn--xl" href={homeHref(locale, SECTION.useCases)}>
            {c.releaseSecondary}
          </a>
        </div>
        <p className="y-fineprint">{c.releaseRequirements}</p>
      </section>
    );
  }

  if (page === "home") {
    return (
      <section id={SECTION.getYui} className="y-closing" aria-labelledby={titleId}>
        <div className="y-closing-yui">
          <YuiMascot size={84} glow />
        </div>
        <h2 id={titleId}>{c.homeHeadline}</h2>
        <p className="y-closing-body">{c.homeBody}</p>
        <p className="y-tagline y-closing-tagline">{c.homeTagline}</p>
        <div className="y-closing-actions">
          <a className="y-btn y-btn--primary y-btn--xl" href={ACCOUNT_SIGN_UP_HREF}>
            {c.homePrimary}
          </a>
          <a className="y-btn y-btn--outline y-btn--xl" href={homeHref(locale, SECTION.howItWorks)}>
            {c.homeSecondary}
          </a>
        </div>
        <p className="y-availability">{c.availability}</p>
      </section>
    );
  }

  return (
    <section id={SECTION.getYui} className="y-closing" aria-labelledby={titleId}>
      <div className="y-closing-yui">
        <YuiMascot size={84} glow />
      </div>
      <h2 id={titleId}>{c.headline}</h2>
      <p className="y-closing-body">{c.body}</p>
      <p className="y-availability">{c.availability}</p>
      <div className="y-closing-actions">
        <a className="y-btn y-btn--primary y-btn--xl" href={homeHref(locale, SECTION.useCases)}>
          {c.featuresPrimary}
        </a>
      </div>
    </section>
  );
}

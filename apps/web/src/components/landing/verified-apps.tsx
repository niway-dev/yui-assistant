import type { Locale } from "@invisible-assistant/i18n";
import { PlayCircle, ShieldCheck, Video } from "lucide-react";
import { VERIFIED_PROVIDERS, newestCheck, type VerifiedProvider } from "./capture-evidence";
import { useLanding } from "./copy";

/** Each provider's brand colour for its tile; anything else gets violet. */
const PROVIDER_COLOR: Record<string, string> = {
  Zoom: "#2D8CFF",
  "Microsoft Teams": "#6264A7",
  "Google Meet": "#00AC47",
  Webex: "#07C1E4",
  Lark: "#3370FF",
  CoderPad: "#E8263B",
  HackerRank: "#1BA94C",
};

function formatDate(locale: Locale, isoDate: string): string {
  // UTC on both sides, so the prerendered text and the hydrated text match.
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}

/**
 * The apps Yui was checked against, derived at build time from
 * `docs/evidence/capture-invisibility.json` (ADR-0074 decision 16): only a
 * provider whose newest recorded run passed appears, with that run's OS. A
 * provider whose run has a published recording links to it. With no
 * verified provider the block renders nothing rather than an empty claim.
 */
export function VerifiedApps({
  providers = VERIFIED_PROVIDERS,
}: {
  providers?: readonly VerifiedProvider[];
}) {
  const { locale, copy } = useLanding();
  const v = copy.verifiedApps;
  const newest = newestCheck(providers);
  if (newest === null) return null;

  return (
    <div className="y-verified">
      <p className="y-verified-head">
        <ShieldCheck
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="y-verified-shield"
        />
        <span className="y-verified-title">{v.headline}</span>
        <span className="y-verified-date">
          {v.checked.replace("{date}", formatDate(locale, newest))}
        </span>
      </p>
      <ul className="y-verified-grid">
        {providers.map((p) => {
          const body = (
            <>
              <span className="y-verified-logo" aria-hidden="true">
                <span style={{ background: PROVIDER_COLOR[p.provider] ?? "var(--y-violet)" }}>
                  <Video size={20} strokeWidth={1.75} />
                </span>
              </span>
              <span className="y-verified-name">{p.provider}</span>
              <span className="y-verified-status">
                <i aria-hidden="true" />
                {v.verified} {v.on.replace("{os}", p.os)}
              </span>
              {p.recording ? (
                <span className="y-verified-watch">
                  <PlayCircle size={13} strokeWidth={1.75} aria-hidden="true" />
                  {v.watch}
                </span>
              ) : null}
            </>
          );
          return (
            <li key={p.provider}>
              {p.recording ? (
                <a
                  className="y-verified-card"
                  href={p.recording}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={v.watchLabel.replace("{provider}", p.provider)}
                >
                  {body}
                </a>
              ) : (
                <div className="y-verified-card">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="y-verified-note">{v.note}</p>
    </div>
  );
}

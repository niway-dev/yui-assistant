import { AudioLines, MessagesSquare, Scan, Sparkles, type LucideIcon } from "lucide-react";
import { runsFor } from "./copy";
import { PageHeading } from "./page-heading";

const RUN_ICON: Record<string, LucideIcon> = {
  transcription: AudioLines,
  reasoning: Sparkles,
  threads: MessagesSquare,
  screen: Scan,
};

/**
 * Plan selection is closed while billing is not live (ADR-0075 decision 8), so this tab
 * shows one early-access state whatever the account's plan row says. Early access is
 * Local models or the user's own keys, which is what `runsFor("license")` describes.
 */
export function PlanTab() {
  return (
    <>
      <PageHeading id="plan-heading" title="Your plan">
        Free during early access.
      </PageHeading>
      <div className="yd-grid">
        <div className="yd-card yd-card--plan yd-card--accent">
          <div className="yd-plan-title">
            <h2>Early access</h2>
            <span className="yd-badge yd-badge--active">Early access</span>
          </div>
          <p className="yd-body">
            Yui is free during early access, with Local models or your own AI keys. Plans and
            billing open later, with notice and an effective date, and nothing is charged until
            then.
          </p>
        </div>

        <div className="yd-card yd-card--table">
          <h2 className="yd-label">WHAT RUNS WHERE</h2>
          <ul className="yd-runs">
            {runsFor("license").map((row) => {
              const RunIcon = RUN_ICON[row.key];
              return (
                <li key={row.key}>
                  <RunIcon size={15} aria-hidden="true" className="yd-run-icon" />
                  <span className="yd-run-key">{row.label}</span>
                  <span className={`yd-run-value yd-run-value--${row.tone}`}>{row.value}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="yd-card">
        <h2 className="yd-card-title">Models and keys</h2>
        <p className="yd-body">
          Keys live in the app’s Settings → Answers, stored in your Mac’s Keychain. They never reach
          this account. Local models run on Apple silicon with no key at all.
        </p>
      </div>
    </>
  );
}

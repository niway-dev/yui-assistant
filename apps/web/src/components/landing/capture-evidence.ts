import evidence from "../../../../../docs/evidence/capture-invisibility.json";

/**
 * One run from `docs/evidence/capture-invisibility.json` (ADR-0074
 * decision 13). Fields the landing does not read are kept loose.
 */
export interface CaptureEvidenceRow {
  provider: string;
  os: string;
  date: string;
  result: string;
  recording: string | null;
}

/** A provider the landing shows as verified, with what backs the claim. */
export interface VerifiedProvider {
  provider: string;
  /** ISO date (YYYY-MM-DD) of the newest passing run. */
  date: string;
  /** The OS that run used, as recorded ("macOS 26"). */
  os: string;
  /** Public recording of that run (an https link, meant to be YouTube). */
  recording: string;
}

/**
 * Display order: ADR-0074 decision 9's provider list. A provider the file
 * names but this list does not goes after these, alphabetically.
 */
const PROVIDER_ORDER = [
  "Zoom",
  "Microsoft Teams",
  "Google Meet",
  "Webex",
  "Lark",
  "CoderPad",
  "HackerRank",
];

/** Only an https link may become a link on the page. */
function safeLink(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * The claim is derived, never typed (ADR-0074 decision 16): a provider is
 * shown when its newest recorded run passed **and** that run has a public
 * recording, so a visitor can watch the test the card claims. A passing run
 * without a recording stays in the file, hidden; adding the recording's URL
 * is what shows it. A newer failing run removes the claim; a provider with
 * no row never appears.
 */
export function verifiedProviders(rows: readonly CaptureEvidenceRow[]): VerifiedProvider[] {
  const newest = new Map<string, CaptureEvidenceRow>();
  for (const row of rows) {
    const seen = newest.get(row.provider);
    // Rows are appended in run order, so on the same date the later row wins.
    if (!seen || row.date >= seen.date) newest.set(row.provider, row);
  }

  const rank = (name: string) => {
    const i = PROVIDER_ORDER.indexOf(name);
    return i === -1 ? PROVIDER_ORDER.length : i;
  };

  return [...newest.values()]
    .flatMap((row) => {
      const recording = safeLink(row.recording);
      if (row.result !== "pass" || recording === null) return [];
      return [{ provider: row.provider, date: row.date, os: row.os, recording }];
    })
    .sort((a, b) => rank(a.provider) - rank(b.provider) || a.provider.localeCompare(b.provider));
}

/** The newest date among the verified providers, or null when there are none. */
export function newestCheck(providers: readonly VerifiedProvider[]): string | null {
  return providers.reduce<string | null>(
    (max, p) => (max === null || p.date > max ? p.date : max),
    null,
  );
}

/** The verified providers from the committed evidence file, read at build time. */
export const VERIFIED_PROVIDERS = verifiedProviders(evidence.rows);

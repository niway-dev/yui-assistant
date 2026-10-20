/**
 * Facts the Terms of Service and the Privacy Policy depend on that the repository cannot prove.
 *
 * Each one is `null` until the owner confirms it. A `null` fact renders as a visible
 * "To be confirmed" marker on the page, and while any fact is `null` both pages show a draft
 * notice at the top. Nothing here is guessed: fill a value only with what the owner confirmed.
 *
 * Owner TODO (see the pull request that added these pages):
 * - `operator`: the legal name of the person or company that operates Yui. The site footer says
 *   "© 2026 Niway"; whether the operator is a registered company, and its exact name, is not
 *   recorded in this repository.
 * - `location`: the operator's city and country (or registered address, if required).
 * - `contactEmail`: the address that answers privacy and account requests, including account
 *   deletion (the dashboard's Settings tab already tells people to write to "us").
 * - `governingLaw`: the law that governs the Terms, for example "the laws of Peru".
 */
export type LegalFact = "operator" | "location" | "contactEmail" | "governingLaw";

export const LEGAL_FACTS: Record<LegalFact, string | null> = {
  operator: null,
  location: null,
  contactEmail: null,
  governingLaw: null,
};

/** What each unconfirmed fact is, as shown in its "To be confirmed" marker. */
export const LEGAL_FACT_LABELS: Record<LegalFact, string> = {
  operator: "operator’s legal name",
  location: "operator’s city and country",
  contactEmail: "contact email",
  governingLaw: "governing law",
};

/** The date both documents were last changed. Bump it with every change to their text. */
export const LEGAL_VERSION_DATE = "2026-10-19";

export function legalFactsConfirmed(facts: Record<LegalFact, string | null> = LEGAL_FACTS) {
  return Object.values(facts).every((value) => value !== null && value.trim() !== "");
}

export const TERMS_PATH = "/terms";
export const PRIVACY_PATH = "/privacy";

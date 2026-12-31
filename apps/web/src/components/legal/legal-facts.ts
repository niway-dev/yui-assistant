/**
 * Facts the Terms of Service and the Privacy Policy depend on that the repository cannot prove.
 *
 * Each one is `null` until the owner confirms it. A `null` fact renders as a visible
 * "To be confirmed" marker on the page, and while any fact is `null` both pages show a draft
 * notice at the top. Nothing here is guessed: fill a value only with what the owner confirmed.
 *
 * Confirmed by the owner on 2026-12-30 (Niway S.A.C., Lima, Peru, contacto@niway.dev, the laws
 * of Peru), matching the CLA and COMMERCIAL.md.
 */
export type LegalFact = "operator" | "location" | "contactEmail" | "governingLaw";

export const LEGAL_FACTS: Record<LegalFact, string | null> = {
  operator: "Niway S.A.C.",
  location: "Lima, Peru",
  contactEmail: "contacto@niway.dev",
  governingLaw: "the laws of Peru",
};

/** What each unconfirmed fact is, as shown in its "To be confirmed" marker. */
export const LEGAL_FACT_LABELS: Record<LegalFact, string> = {
  operator: "operator’s legal name",
  location: "operator’s city and country",
  contactEmail: "contact email",
  governingLaw: "governing law",
};

/** The date both documents were last changed. Bump it with every change to their text. */
export const LEGAL_VERSION_DATE = "2026-12-30";

export function legalFactsConfirmed(facts: Record<LegalFact, string | null> = LEGAL_FACTS) {
  return Object.values(facts).every((value) => value !== null && value.trim() !== "");
}

export const TERMS_PATH = "/terms";
export const PRIVACY_PATH = "/privacy";

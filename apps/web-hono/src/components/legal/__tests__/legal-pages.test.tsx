import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LEGAL_FACTS, LEGAL_VERSION_DATE, legalFactsConfirmed } from "../legal-facts";
import { PrivacyPolicy } from "../privacy-policy";
import { TermsOfService } from "../terms-of-service";

describe("legalFactsConfirmed", () => {
  it("is false while any fact is missing or blank", () => {
    expect(
      legalFactsConfirmed({
        operator: "Operator",
        location: "City, Country",
        contactEmail: "hello@example.com",
        governingLaw: null,
      }),
    ).toBe(false);
    expect(
      legalFactsConfirmed({
        operator: " ",
        location: "City, Country",
        contactEmail: "hello@example.com",
        governingLaw: "the laws of Somewhere",
      }),
    ).toBe(false);
  });

  it("is true once every fact has a value", () => {
    expect(
      legalFactsConfirmed({
        operator: "Operator",
        location: "City, Country",
        contactEmail: "hello@example.com",
        governingLaw: "the laws of Somewhere",
      }),
    ).toBe(true);
  });
});

describe.each([
  ["Terms of Service", TermsOfService, "/privacy", "Privacy Policy"],
  ["Privacy Policy", PrivacyPolicy, "/terms", "Terms of Service"],
] as const)("%s page", (title, Page, otherPath, otherTitle) => {
  it("renders its title and version date", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(screen.getByText(`Last updated ${LEGAL_VERSION_DATE}`)).toBeInTheDocument();
  });

  it("links to the other document and home", () => {
    render(<Page />);
    const nav = screen.getByRole("navigation", { name: "Legal" });
    expect(within(nav).getByRole("link", { name: otherTitle })).toHaveAttribute("href", otherPath);
    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  });

  it("shows unconfirmed facts as visible markers and says it is a draft, never a guess", () => {
    // The facts are unconfirmed in this repository; this test changes when the owner fills them.
    expect(legalFactsConfirmed(LEGAL_FACTS)).toBe(false);
    render(<Page />);
    expect(screen.getByRole("note")).toHaveTextContent("This version is not yet in effect.");
    expect(screen.getAllByText(/\[To be confirmed: /).length).toBeGreaterThan(0);
  });
});

describe("Privacy Policy content", () => {
  it("has the Google user data section the consent screen needs", () => {
    render(<PrivacyPolicy />);
    const section = screen
      .getByRole("heading", { name: "Google sign-in and Google user data" })
      .closest("section")!;
    const text = section.textContent ?? "";
    for (const scope of ["openid", "email", "profile"]) expect(text).toContain(scope);
    expect(text).toContain("Yui calls no other Google API.");
    expect(text).toContain("does not use it to train AI models");
    expect(text).toContain("myaccount.google.com/connections");
    expect(text).toContain(
      "Yui’s use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.",
    );
    expect(within(section).getByRole("link", { name: /User Data Policy/ })).toHaveAttribute(
      "href",
      "https://developers.google.com/terms/api-services-user-data-policy",
    );
  });

  it("describes token storage the way the code does it", () => {
    render(<PrivacyPolicy />);
    // `encryptOAuthTokens` encrypts access and refresh tokens; better-auth keeps the id token as is.
    expect(
      screen.getByText(
        /access and refresh tokens Google issues are encrypted before they are stored/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/stored as Google sent it/)).toBeInTheDocument();
  });

  it("says audio and transcripts stay on the Mac", () => {
    render(<PrivacyPolicy />);
    const section = screen
      .getByRole("heading", { name: "What stays on your Mac" })
      .closest("section")!;
    expect(section).toHaveTextContent("They are not sent to Yui’s servers.");
  });
});

describe("Terms of Service content", () => {
  it("says the user is responsible for the account they sign in with", () => {
    render(<TermsOfService />);
    const section = screen.getByRole("heading", { name: "Your account" }).closest("section")!;
    expect(section).toHaveTextContent("Google, GitHub, Apple or a link sent to your email");
    expect(section).toHaveTextContent("You are responsible for the security of the account");
  });
});

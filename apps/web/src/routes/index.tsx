import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/landing/landing-page";
import { landingHead } from "@/lib/seo";

/**
 * "/" renders the English landing page (issue #86's open question: "/
 * redirects or renders EN" — rendering was chosen over a redirect so this
 * route needs no client-side navigation to produce a complete prerendered
 * page). Its canonical URL is "/en" — see the `rel="canonical"` link in
 * landingHead — so this duplicate render carries no separate SEO weight.
 */
export const Route = createFileRoute("/")({
  head: () => landingHead("en", "/en"),
  component: () => <LandingPage locale="en" pathname="/" />,
});

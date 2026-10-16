import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/landing/landing-page";
import { landingHead } from "@/lib/seo";

/**
 * "/" renders the English Home rather than redirecting, so the prerendered
 * page is complete without client-side navigation. Its canonical URL is
 * "/en" (see `landingHead`), so this alias carries no separate SEO weight.
 */
export const Route = createFileRoute("/")({
  head: () => landingHead("en", "home"),
  component: () => <LandingPage locale="en" pathname="/" />,
});

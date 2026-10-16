import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/landing/landing-page";
import { landingHead } from "@/lib/seo";

export const Route = createFileRoute("/en")({
  head: () => landingHead("en", "home"),
  component: () => <LandingPage locale="en" pathname="/en" />,
});

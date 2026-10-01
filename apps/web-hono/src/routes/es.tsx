import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/landing/landing-page";
import { landingHead } from "@/lib/seo";

export const Route = createFileRoute("/es")({
  head: () => landingHead("es", "/es"),
  component: () => <LandingPage locale="es" pathname="/es" />,
});

import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/landing/landing-page";
import { landingHead } from "@/lib/seo";

export const Route = createFileRoute("/es")({
  head: () => landingHead("es", "home"),
  component: () => <LandingPage locale="es" pathname="/es" />,
});

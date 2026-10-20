import { createFileRoute } from "@tanstack/react-router";
import { FeaturesPage } from "@/components/landing/features-page";
import { landingHead } from "@/lib/seo";

/* See en_.features.tsx for why the segment ends in an underscore. */
export const Route = createFileRoute("/es_/features")({
  head: () => landingHead("es", "features"),
  component: () => <FeaturesPage locale="es" pathname="/es/features" />,
});

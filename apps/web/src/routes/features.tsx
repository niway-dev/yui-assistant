import { createFileRoute } from "@tanstack/react-router";
import { FeaturesPage } from "@/components/landing/features-page";
import { landingHead } from "@/lib/seo";

/**
 * "/features" is the English alias of "/en/features", mirroring "/" → "/en":
 * it renders the English page and declares "/en/features" as canonical.
 */
export const Route = createFileRoute("/features")({
  head: () => landingHead("en", "features"),
  component: () => <FeaturesPage locale="en" pathname="/features" />,
});

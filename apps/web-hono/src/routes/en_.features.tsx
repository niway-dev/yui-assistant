import { createFileRoute } from "@tanstack/react-router";
import { FeaturesPage } from "@/components/landing/features-page";
import { landingHead } from "@/lib/seo";

/*
 * `en_.features` (trailing underscore) keeps this route out of `/en`'s
 * component tree: "/en/features" is a sibling page, not a child rendered
 * inside Home.
 */
export const Route = createFileRoute("/en_/features")({
  head: () => landingHead("en", "features"),
  component: () => <FeaturesPage locale="en" pathname="/en/features" />,
});

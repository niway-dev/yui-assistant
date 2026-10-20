import { createFileRoute } from "@tanstack/react-router";
import { TermsOfService } from "@/components/legal/terms-of-service";
import { SITE_URL } from "@/config";

/**
 * `/terms`: the Terms of Service. Public and unauthenticated: no session fetch, so the URL works
 * for anyone, including Google's OAuth consent screen review. Server-rendered (not in the
 * prerender list, which ADR-0055 keeps to the landing pages).
 */
export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service · Yui" },
      { name: "description", content: "The terms for using Yui for macOS and askyui.app." },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/terms` }],
  }),
  component: TermsOfService,
});

import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPolicy } from "@/components/legal/privacy-policy";
import { SITE_URL } from "@/config";

/**
 * `/privacy`: the Privacy Policy, including the Google user data section the OAuth consent screen
 * asks for. Public and unauthenticated; server-rendered (see `/terms`).
 */
export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy · Yui" },
      {
        name: "description",
        content: "What Yui keeps on your Mac, what your account holds, and who processes it.",
      },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/privacy` }],
  }),
  component: PrivacyPolicy,
});

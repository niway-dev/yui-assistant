import { createFileRoute, redirect } from "@tanstack/react-router";
import { getAuthSession } from "@/lib/auth/get-auth-session";

/**
 * `/` has no page of its own: a signed-in visitor goes to the plan, anyone
 * else to the sign-in page (ADR-0052).
 */
export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    const session = await getAuthSession();
    throw redirect({ to: session ? "/plan" : "/login" });
  },
});

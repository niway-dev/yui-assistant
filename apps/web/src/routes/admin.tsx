import { createFileRoute, redirect } from "@tanstack/react-router";
import { AdminPanel } from "niway-admin-kit/admin";
import { createAdminKitClient } from "niway-admin-kit/client";
import "niway-admin-kit/admin.css";
import { authClient } from "@/lib/auth/auth-client";
import { loadAuthSession } from "@/lib/auth/session-query";
import { signOutAndRedirect } from "@/lib/auth/sign-out";

const client = createAdminKitClient({
  basePath: "/api/admin-kit",
  fetch: async (input, init) => {
    const { data } = await authClient.convex.token();
    const headers = new Headers(init?.headers);
    if (data?.token) headers.set("authorization", `Bearer ${data.token}`);
    return fetch(input, { ...init, headers });
  },
});

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: async ({ context, location }) => {
    const session = await loadAuthSession(context.queryClient);
    if (!session) {
      throw redirect({ to: "/login", search: { next: location.href } });
    }
    return { user: session.user };
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: AdminPage,
});

function AdminPage() {
  const { user } = Route.useRouteContext();

  return (
    <AdminPanel
      client={client}
      branding={{ appName: "Yui Admin" }}
      locale="en"
      user={{ email: user.email, name: user.name }}
      onSignOut={() => void signOutAndRedirect()}
    />
  );
}

import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

/**
 * No query client, no auth context — unlike apps/web-hono, this site has no
 * server data at all (CLAUDE.md: "no server data, no auth, no oRPC"). Every
 * route is static copy, fully prerendered; this router only exists to
 * hydrate that static HTML on the client.
 */
export const getRouter = () =>
  createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultNotFoundComponent: () => <div>Not found.</div>,
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

import type { QueryClient } from "@tanstack/react-query";

import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from "@tanstack/react-router";

import appCss from "../index.css?url";
import type { AuthSession } from "@/lib/auth/types";

export interface RouterAppContext {
  queryClient: QueryClient;
  isAuthenticated: boolean;
  session: AuthSession | null;
}

export const Route = createRootRouteWithContext<RouterAppContext>()({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Yui",
      },
      // Every page of this app needs a session (ADR-0052); none belongs in a
      // search index. The public landing lives on its own host.
      {
        name: "robots",
        content: "noindex",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        href: "/favicon.ico",
      },
    ],
  }),
  component: RootDocument,
});

// Critical inline styles to prevent a flash of unstyled (light) content
// before index.css loads — the Chicha palette this site uses (see
// ../index.css) is dark-only by design, same as apps/desktop's overlay.
const criticalStyles = `
  html, body {
    background-color: #0d0b10;
    color: #f2f2f4;
    margin: 0;
    padding: 0;
  }
`;

function RootDocument() {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: criticalStyles }} />
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}

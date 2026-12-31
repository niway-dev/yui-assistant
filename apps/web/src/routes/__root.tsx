import type { QueryClient } from "@tanstack/react-query";

import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from "@tanstack/react-router";

import { localeFromPathname } from "@/lib/locale-routing";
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
      {
        rel: "apple-touch-icon",
        href: "/apple-touch-icon.png",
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
  // The landing routes ("/", "/en", "/es") are prerendered with a fixed
  // locale and have no client-side locale switch to react to; every other
  // route (auth, dashboard) has no locale segment at all and falls back to the
  // default "en" — see `localeFromPathname`'s own doc comment. Reading the
  // current path once per render is enough either way.
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const locale = localeFromPathname(pathname);

  return (
    <html lang={locale} className="dark" suppressHydrationWarning>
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

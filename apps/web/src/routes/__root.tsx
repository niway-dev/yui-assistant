import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { localeFromPathname } from "@/lib/locale-routing";
import appCss from "../styles/theme.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Yui — your call assistant" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico" },
    ],
  }),
  component: RootDocument,
  notFoundComponent: () => (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <p style={{ padding: 24 }}>Not found.</p>
        <Scripts />
      </body>
    </html>
  ),
});

// Critical inline styles to prevent a flash of unstyled (light) content
// before theme.css loads — the site is dark-only, by design, same as
// apps/desktop's overlay (see apps/web/src/styles/theme.css's own comment).
const criticalStyles = `
  html, body {
    background-color: #0d0b10;
    color: #f2f2f4;
    margin: 0;
    padding: 0;
  }
`;

function RootDocument() {
  // Every route is prerendered with a fixed locale (routes/index.tsx renders
  // "en", routes/en.tsx "en", routes/es.tsx "es") — there is no client-side
  // locale switch to react to, so reading the current path once per render
  // is enough to pick the right `lang`.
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

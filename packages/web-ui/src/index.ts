// Export all components
export * from "./components/accordion";
export * from "./components/button";
export * from "./components/card";
export * from "./components/checkbox";
export * from "./components/dropdown-menu";
export * from "./components/input";
export * from "./components/label";
export * from "./components/markdown-content";
export * from "./components/skeleton";
export * from "./components/sonner";
export * from "./components/table";
export * from "./components/textarea";
export * from "./components/test-component";
export * from "./components/alert";
export * from "./components/badge";
export * from "./components/select";
export * from "./components/dialog";
export * from "./components/alert-dialog";

// Export utilities
export * from "./lib/utils";
export * from "./lib/normalize-markdown";

// No `import "./styles.css"` here on purpose (hub: web/web-ui-package.md,
// "One Tailwind build per app — the app owns it"). A side-effect import of
// this package's own Tailwind build gets bundled into whatever JS chunk
// pulls in a component from here, duplicating the whole utilities/base
// layer into a SECOND stylesheet. In a route-code-split app that second
// stylesheet loads after the app's own theme CSS, and — same specificity,
// later source — silently wins the cascade for every `:root`/`.dark` token
// the app redefines (confirmed empirically in apps/web: every Chicha
// palette override lost to web-ui's shadcn defaults until this line was
// removed). Every consumer already does its own
// `@import "@invisible-assistant/web-ui/styles.css"` in its entry CSS
// (apps/web-hono/src/index.css, apps/web/src/styles/theme.css), which is
// the one copy that should exist.

// import "./components/markdown-content.css";

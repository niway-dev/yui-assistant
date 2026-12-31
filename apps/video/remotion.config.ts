import path from "node:path";
import { Config } from "@remotion/cli/config";

// Remotion loads this file as CommonJS, so there is no import.meta here; every
// script runs from apps/video.
const desktop = path.resolve(process.cwd(), "../desktop/src");
const web = path.resolve(process.cwd(), "../web/src");

type Done = (error?: null, external?: string) => void;

Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
Config.setCrf(16);

// The same two aliases electron.vite.config.ts gives the desktop renderer, so
// its components load here unchanged, and one for the landing's.
Config.overrideWebpackConfig((config) => ({
  ...config,
  // Shared code the renderer never calls imports a few Node built-ins. Vite gives
  // the browser an empty module for those, and so does this.
  externals: ({ request }: { request?: string }, done: Done) =>
    request?.startsWith("node:") ? done(null, "var {}") : done(),
  resolve: {
    ...config.resolve,
    alias: {
      ...config.resolve?.alias,
      "@renderer": path.join(desktop, "renderer/src"),
      "@shared": path.join(desktop, "shared"),
      "@web": web,
    },
  },
}));

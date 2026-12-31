import { resolve } from "path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

// `externalizeDepsPlugin` externalizes exactly what package.json lists under
// `dependencies`, and electron-builder packages exactly that too. Everything else
// is bundled into out/.
//
// That is why the `@invisible-assistant/*` packages sit in devDependencies: they
// export raw TypeScript from `./src/*.ts` with no `dist`, so externalizing them
// would leave Node trying to `require` a .ts file at runtime. Bundling them also
// keeps the app's source out of the shipped asar. Only real, publishable runtime
// deps (electron-updater, zod, @electron-toolkit/*, @google/genai) belong in
// `dependencies` and get left externalized.
//
// `@tanstack/ai` and its provider adapters (`@tanstack/ai-openai`,
// `@tanstack/ai-anthropic`) are the exception, and they need `exclude` here rather than
// living in `devDependencies` like the workspace packages do: it is a real,
// versioned npm package (so `devDependencies` would misrepresent it), but its
// `package.json` `exports` map ships an `import` condition only, no `require`
// (confirmed directly against the installed `@tanstack/ai@0.53.0` — `node
// -e "console.log(require('@tanstack/ai'))"` throws `ERR_PACKAGE_PATH_NOT_EXPORTED`,
// exactly the ESM-only blocker D10 originally rejected TanStack AI over, still
// real for this app's *specific* build output: `apps/desktop` has no root
// `"type": "module"` — see `e2e/app.spec.ts`'s own comment for why not — so
// electron-vite's main/preload builds emit CommonJS, and Node's CJS loader
// cannot `require()` an ESM-only package at runtime no matter what
// `externalizeDepsPlugin` decides). Excluding it here means Vite bundles it
// (and its own transitive ESM dependencies) directly into `out/main/index.js`
// at build time instead, where Vite's own ESM-aware resolver handles the
// `import` condition correctly — sidestepping the CJS/ESM boundary entirely,
// the same fix the reference doc's own "no longer a CommonJS problem" framing
// assumed would already be true and this build's own output proved was not,
// empirically, until this line existed. See the Phase 8 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-tanstackai-is-esm-only-and-this-apps-main-process-is-commonjs
// The adapters ship the same import-only `exports` map, so every `@tanstack/ai*`
// package the main process imports must be listed here: unit tests run under
// Vitest's ESM loader and pass either way, and only `bun run dev` / a packaged
// launch fail, with `ERR_PACKAGE_PATH_NOT_EXPORTED`.
//
// `better-auth` and `@better-auth/electron` (ADR-0059) are the same case: ESM-only packages
// (`"type": "module"`, an `import`/`default` condition and no `require`) imported by the main
// process, so they are bundled too.
const ESM_ONLY_RUNTIME_DEPS = [
  "@tanstack/ai",
  "@tanstack/ai-openai",
  "@tanstack/ai-anthropic",
  "better-auth",
  "@better-auth/electron",
  "opus-decoder",
];
const alias = {
  "@shared": resolve("src/shared"),
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ESM_ONLY_RUNTIME_DEPS })],
    resolve: { alias },
    build: {
      rollupOptions: {
        input: {
          index: resolve("src/main/index.ts"),
          // Stage A speaker embeddings run in their own Node worker thread
          // (ADR-0096); a second entry makes `out/main/embedding-worker.js`
          // build deterministically beside `index.js`.
          "embedding-worker": resolve("src/main/diarization/embedding-worker.ts"),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
  },
  renderer: {
    resolve: {
      alias: {
        ...alias,
        "@renderer": resolve("src/renderer/src"),
      },
    },
    plugins: [react()],
  },
});

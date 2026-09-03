import { defineConfig } from "@playwright/test";

/**
 * Drives the packaged app (`out/main/index.js`), not the dev server — see
 * `e2e/app.spec.ts`. One Electron instance at a time: a second `_electron`
 * launch racing the first over the same `userData` directory is not a
 * scenario this suite needs to support.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  timeout: 30_000,
});

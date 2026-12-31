import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { DEFAULT_LLM_MODEL_ID } from "../src/shared/models/llm-catalog";
import type { DesktopApi } from "../src/shared/types";

/**
 * The packaged app's real entry point — the same file `electron-builder`
 * ships, not the dev server. `bun run build` (the package.json `test:e2e`
 * script runs it first) must have produced `out/` before this test runs.
 *
 * `__dirname`, not `import.meta.url`: this app has no root `"type": "module"`
 * (nested packages don't inherit it, and giving `apps/desktop` its own would
 * flip electron-vite's preload output to `.mjs`, which `src/main/index.ts`'s
 * hardcoded `../preload/index.js` would then fail to find). Playwright's own
 * TS loader runs test files as CommonJS by default, where `__dirname` is
 * simply the ambient, correct tool for this.
 */
const APP_ENTRY = join(__dirname, "../out/main/index.js");

test("the built app opens a window whose renderer cannot reach Node", async () => {
  // A throwaway profile per run: never the developer's real settings.json,
  // and never state left over from a previous run.
  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-"));
  const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
  // The Chromium sandbox has no SUID helper on headless CI runners — add this
  // only there (general-knowledge/monorepos/pr-checks.md), never for a
  // developer running the suite locally.
  if (process.env.CI) args.push("--no-sandbox");

  const app = await electron.launch({ args });

  // Named `page`, deliberately not `window`: the callbacks below run
  // `page.evaluate(() => window...)`, and a local named `window` would shadow
  // the real DOM global they need to reach.
  try {
    // Not `app.firstWindow()`: it resolves on Playwright's first `page` event,
    // which reflects CDP attach order rather than window creation order — with
    // three windows now created in the same tick (`src/main/index.ts`), that
    // occasionally returns the widget or the panel instead of the base app.
    // Wait for the base window by its own URL instead.
    // Look among the windows that already exist before waiting for an event:
    // Playwright holds the app inside `whenReady()` until its own listeners are
    // wired, so the event cannot be missed here — but the session windows are
    // looked up the same way in the other suites, and one idiom is easier to
    // trust than two.
    const page =
      app.windows().find((p) => p.url().includes("surface=main")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
    await page.waitForLoadState("domcontentloaded");

    // The window exists and is really this app's renderer, not a blank page.
    // A fresh profile has no account and needs none (ADR-0093): the first
    // screen is the setup wizard, not the sidebar shell. Found by
    // its test id, not its copy: the heading and label are product text free
    // to change, and this suite runs in whatever locale the runner has.
    await expect(page.getByTestId("setup-wizard")).toBeVisible();

    // Exit criterion (docs/execution-plan.md Phase 1): the renderer cannot
    // reach Node. `contextIsolation: true` + `nodeIntegration: false`
    // (src/main/index.ts) means neither global is reachable from page
    // scripts — this is the thing being proven, not merely the config that
    // is supposed to cause it.
    const requireType = await page.evaluate(
      () => typeof (globalThis as Record<string, unknown>)["require"],
    );
    const processType = await page.evaluate(
      () => typeof (globalThis as Record<string, unknown>)["process"],
    );
    expect(requireType).toBe("undefined");
    expect(processType).toBe("undefined");

    // Every IPC call is typed end to end: a real `invoke` crosses the preload
    // bridge (window.api, built from IPC_CHANNELS + DesktopApi) and returns
    // the packaged app's real version. `evaluate` runs in the app's own
    // renderer, a separate TS program from this test file's — the cast below
    // is what points at the real `window.api` there, it does not weaken the
    // preload's own DesktopApi-typed contextBridge exposure.
    const version: string = await page.evaluate(() =>
      (window as unknown as { api: DesktopApi }).api.app.getVersion(),
    );
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test("a ledger with 3 local entries shows the gate when asking, and Home, History and Settings still open", async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-free-"));
  // A finished setup with no account, and the three local sessions already
  // spent; introducedAt is in the past so this new session is checked.
  writeFileSync(
    join(userDataDir, "settings.json"),
    `${JSON.stringify(
      {
        locale: "en",
        hasCompletedOnboarding: true,
        setupVersion: 1,
        callAudioPromptSeen: true,
        callAudioFirstStartNoteSeen: true,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(userDataDir, "free-sessions.json"),
    JSON.stringify({
      version: 1,
      introducedAt: 1,
      entries: [
        { sessionId: "spent-1", to: "local" },
        { sessionId: "spent-2", to: "local" },
        { sessionId: "spent-3", to: "local" },
      ],
    }),
  );
  const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
  if (process.env.CI) args.push("--no-sandbox");

  const app = await electron.launch({ args });
  try {
    const page =
      app.windows().find((p) => p.url().includes("surface=main")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
    await page.waitForLoadState("domcontentloaded");
    await page.waitForFunction(() => !!(window as unknown as { api?: DesktopApi }).api);

    // Home is the base app, and the spent local sessions are already visible there.
    await expect(page.getByTestId("home-free-sessions")).toHaveText("0 of 3 free sessions left");

    // A profile and a session through the real IPC: the Ask below goes through
    // the panel window's composer and main's free-sessions check.
    await page.evaluate(async (modelId) => {
      const api = (window as unknown as { api: DesktopApi }).api;
      const created = await api.profiles.create({ name: "Free sessions e2e" });
      if (!created.ok) throw new Error(created.error.message);
      await api.session.start(created.value.slug, {
        audioMode: "microphone",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId,
          localModelId: modelId,
        },
      });
    }, DEFAULT_LLM_MODEL_ID);

    const panelPage =
      app.windows().find((p) => p.url().includes("surface=panel")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=panel") }));
    await panelPage.waitForLoadState("domcontentloaded");
    await expect(panelPage.getByTestId("panel")).toBeVisible();

    const composer = panelPage.getByRole("textbox");
    await expect(composer).toBeEnabled();
    await composer.fill("What is the plan?");
    await panelPage.getByRole("button", { name: "Ask", exact: true }).click();

    const gate = panelPage.getByRole("dialog", {
      name: "You've used your 3 free sessions",
    });
    await expect(gate).toBeVisible();
    await expect(gate).toContainText("Sign in to get 5 more.");
    await expect(gate.getByRole("button", { name: "Sign in and get 5 more" })).toBeVisible();
    await expect(gate.getByRole("button", { name: "Not now" })).toBeVisible();
    await expect(panelPage.getByTestId("free-sessions-refusal")).toBeVisible();
    await gate.getByRole("button", { name: "Not now" }).click();
    await expect(gate).toBeHidden();

    // End the call through IPC; the base app returns and every page still opens.
    await page.evaluate(async () => {
      await (window as unknown as { api: DesktopApi }).api.session.close();
    });
    await expect(page.getByTestId("home-free-sessions")).toBeVisible();

    await page.getByRole("button", { name: /^History/ }).click();
    await expect(page.getByRole("navigation", { name: "History" })).toBeVisible();

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();

    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("home-free-sessions")).toBeVisible();
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

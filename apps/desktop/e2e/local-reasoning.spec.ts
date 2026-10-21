import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { DEFAULT_LLM_MODEL_ID, llmCatalogEntry } from "../src/shared/models/llm-catalog";
import { llamaBinaryPath, llamaModelPath } from "../src/main/transcription/runtime-locator";
import { sherpaBinaryPath } from "../src/main/transcription/sherpa-process";
import type { DesktopApi } from "../src/shared/types";

const runtimeData =
  process.env.OVERLAY_RUNTIME_USER_DATA ??
  join(homedir(), "Library", "Application Support", "desktop");

test("a confidential profile gets a real local answer through the built app without a Gemini key", async () => {
  test.skip(
    process.platform !== "darwin" || process.arch !== "arm64",
    "local setup is macOS arm64 only",
  );
  test.skip(
    !existsSync(llamaBinaryPath(runtimeData)) ||
      !existsSync(sherpaBinaryPath(runtimeData)) ||
      !existsSync(llamaModelPath(runtimeData, llmCatalogEntry(DEFAULT_LLM_MODEL_ID)!.file)),
    "run bun run setup:local first",
  );
  test.setTimeout(240_000);
  const userData = mkdtempSync(join(tmpdir(), "invisible-local-e2e-"));
  mkdirSync(join(userData, "runtimes"));
  for (const engine of ["llama-server", "sherpa-onnx"]) {
    symlinkSync(join(runtimeData, "runtimes", engine), join(userData, "runtimes", engine));
  }
  symlinkSync(join(runtimeData, "models"), join(userData, "models"));
  const app = await electron.launch({
    args: [
      join(__dirname, "../out/main/index.js"),
      `--user-data-dir=${userData}`,
      ...(process.env.CI ? ["--no-sandbox"] : []),
    ],
    env: { ...process.env, OVERLAY_REPLAY_WAV_SYSTEM: join(__dirname, "fixtures/replay-them.wav") },
  });
  try {
    const page =
      app.windows().find((p) => p.url().includes("surface=main")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
    await page.waitForLoadState("domcontentloaded");
    await page.waitForFunction(() => !!(window as unknown as { api: DesktopApi }).api);
    const answer = await page.evaluate(async (localModelId) => {
      const api = (window as unknown as { api: DesktopApi }).api;
      if (await api.credentials.geminiHasKey())
        throw new Error("The isolated test must have no cloud key");
      if (!(await api.llmModels.available())) throw new Error("Local artifacts were not resolved");
      const profile = await api.profiles.create({
        name: "Local smoke",
        confidential: true,
        instructions: "Answer briefly.",
      });
      if (!profile.ok) throw new Error(profile.error.message);
      await api.session.start(profile.value.slug, {
        audioMode: "system",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        // The local tier: session:start refuses a tier that is coming soon.
        // The confidential profile still forces this Mac on its own; that rule
        // is unit-tested in overlay-core.
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: localModelId,
          localModelId,
        },
      });
      return await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          unsubscribe();
          reject(new Error("Local Ask timed out"));
        }, 120_000);
        const unsubscribe = api.ask.onChunk(({ event }) => {
          if (
            event.type === "done" ||
            event.type === "error" ||
            event.type === "refused" ||
            event.type === "cancelled"
          ) {
            clearTimeout(timer);
            unsubscribe();
            if (event.type === "done") resolve(event.text);
            else reject(new Error(JSON.stringify(event)));
          }
        });
        void api.ask
          .ask({
            profileSlug: profile.value.slug,
            question: "What is two plus two? Answer briefly.",
            mode: "general",
          })
          .catch((error) => {
            clearTimeout(timer);
            unsubscribe();
            reject(error);
          });
      });
    }, DEFAULT_LLM_MODEL_ID);
    expect(answer.trim().length).toBeGreaterThan(0);
    await expect
      .poll(() => existsSync(join(userData, "runtimes", "llama-server.json")))
      .toBe(false);
    console.log(`Built app local answer: ${answer}`);
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});

import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { registerLocalReasoning } from "../src/main/reasoning/local-reasoning";
import { startLlamaServer } from "../src/main/reasoning/llama-process";
import { transcriptionEngineFor } from "../src/main/transcription/engines";

/**
 * Real inference, using the production adapters and isolated PID records.
 *
 * `transcriptionModelId` is passed through to the engine's locator and is
 * unused by the only engine there is — Parakeet ships one checkpoint
 * (ADR-0022) — kept because the locator signature takes it and a second
 * checkpoint would need it.
 */
export async function smokeLocal(userData: string, transcriptionModelId: string, llmModel: string) {
  const records = await mkdtemp(join(tmpdir(), "invisible-local-smoke-"));
  const engine = transcriptionEngineFor("local-parakeet");
  let transcriber: Awaited<ReturnType<typeof engine.startProcess>> | undefined;
  let local: Awaited<ReturnType<typeof registerLocalReasoning>> | undefined;
  try {
    const resolution = await engine.locate(userData, transcriptionModelId);
    if (!resolution.ok) throw new Error(resolution.instructions);
    transcriber = await engine.startProcess({
      userData,
      binaryPath: resolution.binaryPath,
      modelPath: resolution.modelPath,
      vadModelPath: resolution.vadModelPath,
      engineRunId: randomUUID(),
    });
    const wav = await readFile(new URL("../e2e/fixtures/replay-them.wav", import.meta.url));
    const transcript = await engine
      .createPort(transcriber.baseUrl)
      .transcribe(wav, AbortSignal.timeout(120_000));
    if (!transcript.text.trim()) {
      throw new Error("the transcription engine returned an empty transcript");
    }
    console.log(`Transcription inference: ${transcript.text}`);
    // Keep the transcriber loaded to prove both models fit in memory together.
    local = await registerLocalReasoning({
      userData,
      cleanupOrphans: async () => "none",
      startServer: (options) => startLlamaServer({ ...options, userData: records }),
    });
    const answer = await collectProviderResponse(
      local.port.sendToProvider(
        {
          model: llmModel,
          systemPrompt: "Answer briefly in one sentence.",
          messages: [{ role: "user", content: `Summarize this transcript: ${transcript.text}` }],
        },
        AbortSignal.timeout(120_000),
      ),
    );
    if (!answer.text.trim()) throw new Error("The local model returned an empty answer");
    console.log(`Local reasoning: ${answer.text}`);
  } finally {
    await local?.stop();
    await transcriber?.stop();
    await rm(records, { recursive: true, force: true });
  }
  console.log("Real local transcription and reasoning passed; both child processes stopped.");
}

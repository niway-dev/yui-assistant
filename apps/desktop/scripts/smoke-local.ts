import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { registerLocalReasoning } from "../src/main/reasoning/local-reasoning";
import { startLlamaServer } from "../src/main/reasoning/llama-process";
import { startWhisperServer } from "../src/main/transcription/whisper-process";
import { createWhisperServerTranscription } from "../src/main/transcription/whisper-server-transcription";
import { whisperBinaryPath, whisperModelPath } from "../src/main/transcription/runtime-locator";

/** Real inference, using the production adapters and isolated PID records. */
export async function smokeLocal(userData: string, whisperModel: string, llmModel: string) {
  const records = await mkdtemp(join(tmpdir(), "invisible-local-smoke-"));
  let whisper: Awaited<ReturnType<typeof startWhisperServer>> | undefined;
  let local: Awaited<ReturnType<typeof registerLocalReasoning>> | undefined;
  try {
    whisper = await startWhisperServer({
      userData: records,
      binaryPath: whisperBinaryPath(userData),
      modelPath: whisperModelPath(userData, whisperModel),
      engineRunId: randomUUID(),
      readinessTimeoutMs: 120_000,
    });
    const wav = await readFile(new URL("../e2e/fixtures/replay-them.wav", import.meta.url));
    const transcript = await createWhisperServerTranscription(whisper.baseUrl).transcribe(
      wav,
      AbortSignal.timeout(120_000),
    );
    if (!transcript.text.trim()) throw new Error("Whisper returned an empty transcript");
    console.log(`Whisper inference: ${transcript.text}`);
    // Keep Whisper loaded to prove both models fit in memory together.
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
    await whisper?.stop();
    await rm(records, { recursive: true, force: true });
  }
  console.log("Real local transcription and reasoning passed; both child processes stopped.");
}

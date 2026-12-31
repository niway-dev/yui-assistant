import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpeakerEmbeddingPort } from "@invisible-assistant/overlay-core/speaker-embedding-port";
import { LiveDiarizer, existingNextVoiceIndex, type ManagedEmbeddingPort } from "./live-diarizer";

const temporaryDirectories: string[] = [];

function tempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), "live-diarizer-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** PCM16 bytes where every sample carries the same byte, for identity checks. */
function pcm(samples: number, lowByte: number): Uint8Array {
  const bytes = new Uint8Array(samples * 2);
  bytes.fill(lowByte);
  return bytes;
}

function modelPath(): string {
  return "/tmp/campplus.onnx";
}

describe("LiveDiarizer audio cropping", () => {
  it("copies the last four seconds for a final, never aliasing or detaching the original buffer", async () => {
    const received: Int16Array[] = [];
    const createPort = vi.fn(
      (_modelPath: string): SpeakerEmbeddingPort => ({
        extract: async (pcm16) => {
          received.push(pcm16);
          return new Float32Array([1, 0, 0, 0]);
        },
      }),
    );
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const twelveSeconds = pcm(12 * 16_000, 0x11);
    // Mark the last four seconds so the slice source is unambiguous.
    twelveSeconds.fill(0x22, 8 * 16_000 * 2);
    const originalBuffer = twelveSeconds.buffer;

    const embedding = await diarizer.extractForFinal(twelveSeconds, 16_000, 12_000);

    expect(embedding).toEqual(new Float32Array([1, 0, 0, 0]));
    expect(received).toHaveLength(1);
    expect(received[0]).toHaveLength(64_000); // 4 s at 16 kHz
    expect(received[0]![0]).toBe(0x2222);
    expect(received[0]![63_999]).toBe(0x2222);
    expect(received[0]!.buffer).not.toBe(originalBuffer);
    expect(twelveSeconds.byteLength).toBe(384_000);
    expect(twelveSeconds.buffer).toBe(originalBuffer);
    expect(new Uint16Array(twelveSeconds.buffer)[0]).toBe(0x1111);
  });

  it("copies a short final as well, so the caller keeps its own buffer", async () => {
    const received: Int16Array[] = [];
    const createPort = (): SpeakerEmbeddingPort => ({
      extract: async (pcm16) => {
        received.push(pcm16);
        return new Float32Array([1, 0, 0, 0]);
      },
    });
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const oneSecond = pcm(16_000, 0x33);
    await diarizer.extractForFinal(oneSecond, 16_000, 1_000);
    expect(received[0]).toHaveLength(16_000);
    expect(received[0]!.buffer).not.toBe(oneSecond.buffer);
    expect(oneSecond.byteLength).toBe(32_000);
  });

  it("drops a trailing odd byte so 16-bit PCM stays aligned", async () => {
    const received: Int16Array[] = [];
    const createPort = (): SpeakerEmbeddingPort => ({
      extract: async (pcm16) => {
        received.push(pcm16);
        return new Float32Array([1, 0, 0, 0]);
      },
    });
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const odd = new Uint8Array(32_001);
    odd.fill(0x44, 0, 32_000);
    odd[32_000] = 0xff;
    await diarizer.extractForFinal(odd, 16_000, 1_000);
    expect(received[0]).toHaveLength(16_000);
    expect(received[0]![0]).toBe(0x4444);
    expect(received[0]![15_999]).toBe(0x4444);
    expect(odd.byteLength).toBe(32_001);
  });
});

describe("LiveDiarizer final priority", () => {
  const embeddingA = new Float32Array([1, 0, 0, 0]);
  const embeddingB = new Float32Array([0, 1, 0, 0]);

  it("lets a final wait in the one-slot waiter behind a preview instead of returning worker-busy", async () => {
    let releasePreview!: (value: Float32Array | null) => void;
    const calls: number[] = [];
    let first = true;
    const createPort = (): SpeakerEmbeddingPort => ({
      extract: async (pcm16) => {
        calls.push(pcm16[0]!);
        if (first) {
          first = false;
          return new Promise((resolve) => {
            releasePreview = resolve;
          });
        }
        return embeddingB;
      },
    });
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const previewPromise = diarizer.extractForPreview(pcm(16_000, 0x01), 16_000, 1_000);
    expect(diarizer.hasWaitingFinal()).toBe(false);

    const finalPromise = diarizer.extractForFinal(pcm(16_000, 0x02), 16_000, 1_000);
    expect(diarizer.hasWaitingFinal()).toBe(true);
    // Previews are blocked immediately while a final is queued or running.
    await expect(diarizer.extractForPreview(pcm(16_000, 0x03), 16_000, 1_000)).resolves.toBeNull();
    expect(calls).toEqual([0x0101]);

    releasePreview(embeddingA);
    await expect(previewPromise).resolves.toEqual(embeddingA);
    await expect(finalPromise).resolves.toEqual(embeddingB);
    expect(calls).toEqual([0x0101, 0x0202]);
    expect(diarizer.hasWaitingFinal()).toBe(false);
  });

  it("bounds the final waiter by its budget when the lower-priority job never frees the worker", async () => {
    let releasePreview!: (value: Float32Array | null) => void;
    const calls: number[] = [];
    const createPort = (): SpeakerEmbeddingPort => ({
      extract: async (pcm16) => {
        calls.push(pcm16[0]!);
        return new Promise((resolve) => {
          releasePreview = resolve;
        });
      },
    });
    const diarizer = new LiveDiarizer({
      modelPath: modelPath(),
      createPort,
      finalWaitBudgetMs: 25,
    });
    const previewPromise = diarizer.extractForPreview(pcm(16_000, 0x01), 16_000, 1_000);
    const started = Date.now();
    const finalResult = await diarizer.extractForFinal(pcm(16_000, 0x02), 16_000, 1_000);
    expect(finalResult).toBeNull();
    expect(Date.now() - started).toBeLessThan(250);
    expect(diarizer.hasWaitingFinal()).toBe(false);
    expect(calls).toEqual([0x0101]);

    releasePreview(embeddingA);
    await previewPromise;
  });

  it("returns null for a pre-aborted final and for disabled extraction without creating a port", async () => {
    const createPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: async () => embeddingA,
      }),
    );
    const disabler = new LiveDiarizer({ modelPath: modelPath(), createPort, enabled: () => false });
    await expect(disabler.extractForFinal(pcm(16_000, 0x01), 16_000, 1_000)).resolves.toBeNull();
    expect(createPort).not.toHaveBeenCalled();

    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const controller = new AbortController();
    controller.abort();
    await expect(
      diarizer.extractForFinal(pcm(16_000, 0x01), 16_000, 1_000, controller.signal),
    ).resolves.toBeNull();
    expect(createPort).not.toHaveBeenCalled();
  });
});

describe("LiveDiarizer previewVoiceId (ADR-0096)", () => {
  const embeddingA = new Float32Array([1, 0, 0, 0]);

  it("crops a preview to the last 3 s and attributes read-only without mutating clusters", async () => {
    const received: Int16Array[] = [];
    const createPort = vi.fn(
      (_modelPath: string): SpeakerEmbeddingPort => ({
        extract: async (pcm16) => {
          received.push(pcm16);
          return embeddingA;
        },
      }),
    );
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    diarizer.onSessionStarted("s1");
    expect(diarizer.assign("them", embeddingA, 2_000)).toBe("them:1");

    const twelveSeconds = pcm(12 * 16_000, 0x11);
    twelveSeconds.fill(0x22, 9 * 16_000 * 2);
    const originalBuffer = twelveSeconds.buffer;
    const voiceId = await diarizer.previewVoiceId("system", twelveSeconds, 16_000, 1_400);

    expect(voiceId).toBe("them:1");
    expect(received).toHaveLength(1);
    expect(received[0]).toHaveLength(48_000); // last 3 s at 16 kHz
    expect(received[0]![0]).toBe(0x2222);
    expect(received[0]![47_999]).toBe(0x2222);
    expect(received[0]!.buffer).not.toBe(originalBuffer);
    expect(twelveSeconds.byteLength).toBe(384_000);
    expect(new Uint16Array(twelveSeconds.buffer)[0]).toBe(0x1111);

    // An unrelated preview embedding matches nothing and never spawns a cluster:
    // the next real assignment still gets the next number.
    const unrelatedPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: async () => new Float32Array([0, 1, 0, 0]),
      }),
    );
    const readOnly = new LiveDiarizer({ modelPath: modelPath(), createPort: unrelatedPort });
    readOnly.onSessionStarted("s1");
    expect(readOnly.assign("them", embeddingA, 2_000)).toBe("them:1");
    await expect(
      readOnly.previewVoiceId("system", pcm(16_000, 0x01), 16_000, 2_000),
    ).resolves.toBeNull();
    expect(readOnly.assign("them", new Float32Array([0, 1, 0, 0]), 2_000)).toBe("them:2");
  });

  it("returns null immediately when disabled, model-less, short, cluster-less, aborted or busy", async () => {
    const createPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: async () => embeddingA,
      }),
    );
    const audio = pcm(16_000, 0x01);

    const disabled = new LiveDiarizer({
      modelPath: modelPath(),
      createPort,
      enabled: () => false,
    });
    disabled.onSessionStarted("s1");
    expect(disabled.assign("them", embeddingA, 2_000)).toBe("them:1");
    await expect(disabled.previewVoiceId("system", audio, 16_000, 2_000)).resolves.toBeNull();

    const noModel = new LiveDiarizer({ modelPath: () => null, createPort });
    noModel.onSessionStarted("s1");
    expect(noModel.assign("them", embeddingA, 2_000)).toBe("them:1");
    await expect(noModel.previewVoiceId("system", audio, 16_000, 2_000)).resolves.toBeNull();

    const tooShort = new LiveDiarizer({ modelPath: modelPath(), createPort });
    tooShort.onSessionStarted("s1");
    expect(tooShort.assign("them", embeddingA, 2_000)).toBe("them:1");
    await expect(tooShort.previewVoiceId("system", audio, 16_000, 1_199)).resolves.toBeNull();

    const noCluster = new LiveDiarizer({ modelPath: modelPath(), createPort });
    noCluster.onSessionStarted("s1");
    await expect(noCluster.previewVoiceId("system", audio, 16_000, 2_000)).resolves.toBeNull();

    const aborted = new LiveDiarizer({ modelPath: modelPath(), createPort });
    aborted.onSessionStarted("s1");
    expect(aborted.assign("them", embeddingA, 2_000)).toBe("them:1");
    const controller = new AbortController();
    controller.abort();
    await expect(
      aborted.previewVoiceId("system", audio, 16_000, 2_000, controller.signal),
    ).resolves.toBeNull();
    expect(createPort).not.toHaveBeenCalled();

    let releasePreview!: (value: Float32Array | null) => void;
    const busyPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: async () =>
          new Promise((resolve) => {
            releasePreview = resolve;
          }),
      }),
    );
    const busy = new LiveDiarizer({ modelPath: modelPath(), createPort: busyPort });
    busy.onSessionStarted("s1");
    expect(busy.assign("them", embeddingA, 2_000)).toBe("them:1");
    const running = busy.extractForPreview(audio, 16_000, 2_000);
    await expect(busy.previewVoiceId("system", audio, 16_000, 2_000)).resolves.toBeNull();
    const finalPromise = busy.extractForFinal(audio, 16_000, 2_000);
    expect(busy.hasWaitingFinal()).toBe(true);
    await expect(busy.previewVoiceId("system", audio, 16_000, 2_000)).resolves.toBeNull();
    releasePreview(embeddingA);
    await expect(running).resolves.toEqual(embeddingA);
    releasePreview(embeddingA);
    await expect(finalPromise).resolves.toEqual(embeddingA);
    expect(busyPort).toHaveBeenCalledTimes(1);
  });

  it("returns null when the session changes while preview audio is extracting", async () => {
    let resolveExtraction!: (value: Float32Array | null) => void;
    const createPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: () =>
          new Promise((resolve) => {
            resolveExtraction = resolve;
          }),
      }),
    );
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    diarizer.onSessionStarted("s1");
    expect(diarizer.assign("them", embeddingA, 2_000)).toBe("them:1");
    const pending = diarizer.previewVoiceId("system", pcm(16_000, 0x01), 16_000, 2_000);
    diarizer.onSessionStarted("s2");
    resolveExtraction(embeddingA);
    await expect(pending).resolves.toBeNull();
  });
});

describe("LiveDiarizer session and cluster lifecycle", () => {
  it("preserves clusterers for the same session and starts new ones at initialNextIndex", () => {
    const createPort = (): SpeakerEmbeddingPort => ({
      extract: async () => new Float32Array([1, 0, 0, 0]),
    });
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const voiceA = new Float32Array([1, 0, 0, 0]);
    const voiceB = new Float32Array([0, 1, 0, 0]);

    diarizer.onSessionStarted("s1");
    expect(diarizer.assign("them", voiceA, 1_000)).toBe("them:1");

    // Same session id (same-process resume): the existing cluster is kept.
    diarizer.onSessionStarted("s1");
    expect(diarizer.assign("them", voiceA, 1_000)).toBe("them:1");

    // A continued call after restart starts at max used + 1, never reusing them:1.
    diarizer.onSessionStarted("s2", { them: 3 });
    expect(diarizer.assign("them", voiceA, 1_000)).toBe("them:3");
    expect(diarizer.assign("them", voiceB, 1_000)).toBe("them:4");
  });

  it("restarts the worker at most once per session and resets that budget on a new session", async () => {
    const ports: Array<
      ManagedEmbeddingPort & { disposed: boolean; extract: ReturnType<typeof vi.fn> }
    > = [];
    const createPort = vi.fn((_modelPath: string): SpeakerEmbeddingPort => {
      const index = ports.length;
      const port = {
        disposed: false,
        extract: vi.fn(async () => {
          if (index < 2) throw new Error("worker crashed");
          return new Float32Array([1, 0, 0, 0]);
        }),
        dispose() {
          port.disposed = true;
        },
      };
      ports.push(port);
      return port;
    });
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort });
    const audio = pcm(16_000, 0x01);

    diarizer.onSessionStarted("s1");
    await expect(diarizer.extractForFinal(audio, 16_000, 1_000)).resolves.toBeNull();
    expect(createPort).toHaveBeenCalledTimes(1);
    expect(ports[0]!.disposed).toBe(true);

    // One restart used: the next failure disables Stage A for this session.
    await expect(diarizer.extractForFinal(audio, 16_000, 1_000)).resolves.toBeNull();
    expect(createPort).toHaveBeenCalledTimes(2);
    expect(ports[1]!.disposed).toBe(true);

    await expect(diarizer.extractForFinal(audio, 16_000, 1_000)).resolves.toBeNull();
    expect(createPort).toHaveBeenCalledTimes(2);

    // A new session gets a fresh restart budget and a fresh port.
    diarizer.onSessionStarted("s2");
    await expect(diarizer.extractForFinal(audio, 16_000, 1_000)).resolves.toEqual(
      new Float32Array([1, 0, 0, 0]),
    );
    expect(createPort).toHaveBeenCalledTimes(3);
  });

  it("dispose stops the worker and makes later extractions return null", async () => {
    const port = {
      disposed: false,
      extract: vi.fn(async () => new Float32Array([1, 0, 0, 0])),
      dispose() {
        port.disposed = true;
      },
    };
    const diarizer = new LiveDiarizer({ modelPath: modelPath(), createPort: () => port });
    diarizer.onSessionStarted("s1");
    await diarizer.extractForFinal(pcm(16_000, 0x01), 16_000, 1_000);
    diarizer.dispose();
    expect(port.disposed).toBe(true);
    await expect(diarizer.extractForFinal(pcm(16_000, 0x01), 16_000, 1_000)).resolves.toBeNull();
  });
});

describe("existingNextVoiceIndex", () => {
  it("scans events.jsonl and speakers.json for the highest voice number per channel", () => {
    const sessionsRoot = tempDir();
    const sessionId = "s1";
    const dir = join(sessionsRoot, sessionId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "events.jsonl"),
      [
        JSON.stringify({
          t: 1,
          kind: "gap",
          channel: "system",
          durationMs: 1,
          reason: "decode-failed",
        }),
        JSON.stringify({ t: 2, kind: "speech", speaker: "them", text: "one", voiceId: "them:2" }),
        JSON.stringify({ t: 3, kind: "speech", speaker: "me", text: "two", voiceId: "me:1" }),
        JSON.stringify({
          t: 4,
          kind: "speech",
          speaker: "them",
          text: "invalid",
          voiceId: "them:0",
        }),
        "{broken line",
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "speakers.json"),
      JSON.stringify({
        version: 1,
        refined: { "100:them": "them:5" },
        overrides: { "200:me": "me:2" },
        merges: { "them:4": "them:2" },
        labels: { "them:4": { name: "Ana" }, "me:1": { name: "Me" } },
        refinement: { status: "not-started", coversParts: [], attempts: 0 },
      }),
    );

    expect(existingNextVoiceIndex(sessionsRoot, sessionId)).toEqual({ me: 3, them: 6 });
  });

  it("returns an empty index for a fresh or invalid session", () => {
    const sessionsRoot = tempDir();
    expect(existingNextVoiceIndex(sessionsRoot, "missing")).toEqual({});
    expect(existingNextVoiceIndex(sessionsRoot, "../escape")).toEqual({});
  });
});

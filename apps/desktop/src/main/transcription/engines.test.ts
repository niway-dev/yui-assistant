import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LOCAL_TRANSCRIPTION_MODES,
  transcriptionEngineFor,
  transcriptionEngineInstalled,
} from "./engines";
import { SHERPA_VERSION, PARAKEET_MODEL_DIR } from "./sherpa-process";
import { cleanupOrphanedEngine, engineRecordPath, type EngineRecord } from "./engine-record";
import { clearSinks, registerSink } from "../observability/log";
import type { LogRecord } from "@shared/types/log";
import { existsSync } from "node:fs";

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "engines-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

async function installParakeet(): Promise<void> {
  const bin = join(userData, "runtimes", "sherpa-onnx", SHERPA_VERSION, "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "sherpa-onnx-offline-websocket-server"), "");
  const model = join(userData, "models", "parakeet", PARAKEET_MODEL_DIR);
  await mkdir(model, { recursive: true });
  for (const file of ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"]) {
    await writeFile(join(model, file), "");
  }
}

describe("transcriptionEngineFor", () => {
  it("returns one engine per selectable mode, each tagged with the mode it serves", () => {
    for (const mode of LOCAL_TRANSCRIPTION_MODES) {
      expect(transcriptionEngineFor(mode).mode).toBe(mode);
    }
  });

  it("refuses a mode nothing implements rather than falling back to a local engine", () => {
    expect(() => transcriptionEngineFor("gemini-live")).toThrow(/no engine implements/);
  });
});

describe("transcriptionEngineInstalled", () => {
  it("is false until the runtime and all four model files exist", async () => {
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(false);
    await installParakeet();
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(true);
  });

  it("is false for a mode no engine implements, rather than throwing", async () => {
    // `transcriptionEngineFor` throws for `gemini-live` on purpose; this
    // question is asked to grey out a choice, so it must answer instead.
    expect(await transcriptionEngineInstalled("gemini-live", userData, "parakeet")).toBe(false);
  });

  it("needs every model file, not just the directory", async () => {
    // A half-finished install is the failure mode the four-file check exists
    // for: a v3 encoder beside v2's tokens decodes to noise (ADR-0022).
    await installParakeet();
    await rm(join(userData, "models", "parakeet", PARAKEET_MODEL_DIR, "tokens.txt"));
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(false);
  });
});

describe("the Parakeet engine's missing-runtime instructions", () => {
  it("points at the in-app download when only the weights are missing", async () => {
    await installParakeet();
    await rm(join(userData, "models", "parakeet", PARAKEET_MODEL_DIR), { recursive: true });

    const resolution = await transcriptionEngineFor("local-parakeet").locate(userData, "parakeet");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.instructions).toMatch(/Download it from Home or Settings/);
    expect(resolution.instructions).not.toMatch(/setup-local-sherpa/);
    expect(resolution.missing.every((m) => m.what === "model")).toBe(true);
  });

  it("still names the setup script when the engine binary itself is missing", async () => {
    const resolution = await transcriptionEngineFor("local-parakeet").locate(userData, "parakeet");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.instructions).toMatch(/setup-local-sherpa/);
    expect(resolution.missing.some((m) => m.what === "binary")).toBe(true);
  });
});

describe("orphan cleanup with identity, not just a PID (spec D5)", () => {
  const record = (over: Partial<EngineRecord> = {}): EngineRecord => ({
    pid: 4242,
    port: 50_000,
    binaryPath: "/app/engines/sherpa-onnx/bin/sherpa-onnx-offline-websocket-server",
    engineRunId: "old-run",
    spawnedAt: 1,
    ownerPid: 99_999,
    ownerStartTime: "Mon Oct 13 09:00:00 2026",
    childStartTime: "Mon Oct 13 09:00:01 2026",
    ...over,
  });
  async function writeRecord(r: EngineRecord): Promise<string> {
    const path = engineRecordPath(userData, "sherpa-onnx");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(path, JSON.stringify(r));
    return path;
  }
  /** A process table: pid -> [start time, executable]. */
  function processes(table: Record<number, [string, string]>) {
    const killed: number[] = [];
    return {
      killed,
      deps: {
        isAlive: (pid: number) => pid in table,
        startTime: async (pid: number) => table[pid]?.[0] ?? null,
        command: async (pid: number) => table[pid]?.[1] ?? null,
        kill: (pid: number) => {
          killed.push(pid);
          return true;
        },
      },
    };
  }

  it("kills a child whose pid, executable and start time match and whose owner is gone", async () => {
    const r = record();
    const path = await writeRecord(r);
    const p = processes({ [r.pid]: [r.childStartTime!, r.binaryPath] });

    await expect(cleanupOrphanedEngine(path, p.deps)).resolves.toBe("killed");
    expect(p.killed).toEqual([r.pid]);
    expect(existsSync(path)).toBe(false);
  });

  it("leaves a child alone whose owner is still alive", async () => {
    const r = record();
    const path = await writeRecord(r);
    const p = processes({
      [r.pid]: [r.childStartTime!, r.binaryPath],
      [r.ownerPid]: [r.ownerStartTime!, "/app/Electron"],
    });

    await expect(cleanupOrphanedEngine(path, p.deps)).resolves.toBe("owner-alive");
    expect(p.killed).toEqual([]);
  });

  it("logs and never kills a PID that now belongs to another process", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "orphan-test", write: (x) => records.push(x) });
    try {
      const r = record();
      const path = await writeRecord(r);
      const p = processes({ [r.pid]: ["Tue Oct 14 08:00:00 2026", "/usr/bin/vim"] });

      await expect(cleanupOrphanedEngine(path, p.deps)).resolves.toBe("unknown-identity");
      expect(p.killed).toEqual([]);
      expect(records.some((x) => x.event === "transcription.orphanSkipped")).toBe(true);
    } finally {
      clearSinks();
    }
  });

  it("does nothing without a record, and clears a record whose child is gone", async () => {
    const p = processes({});
    await expect(
      cleanupOrphanedEngine(engineRecordPath(userData, "sherpa-onnx"), p.deps),
    ).resolves.toBe("none");
    const path = await writeRecord(record());
    await expect(cleanupOrphanedEngine(path, p.deps)).resolves.toBe("none");
    expect(existsSync(path)).toBe(false);
  });
});

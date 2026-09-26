/**
 * What a measurement was taken on, captured beside it.
 *
 * The gap this closes is concrete. The 2026-09-22 spike recorded Whisper at
 * 3.60% WER; the same engine, same model and same documented flags measured
 * 3.75% on 2026-09-26, and **nothing in the record explains the 0.15 pp**. The
 * machine, the OS, the thread counts and the exact model bytes were not stored,
 * so the difference cannot be attributed and every comparison against that
 * number carries an unknown.
 *
 * Model *hashes* rather than a version string, because ADR-0022's migration
 * showed a directory name is not identity: `engines.sh` pointed at the v2
 * checkpoint for hours after the app moved to v3, and a run would have reported
 * old weights under the new name.
 *
 * Run: bun tools/stt-bench/environment.ts [--parakeet-model-dir NAME]
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface EnvironmentRecord {
  capturedAt: string;
  machine: { model: string; chip: string; memoryGb: number; os: string; arch: string };
  tools: { bun: string; ffmpeg: string };
  engines: {
    sherpaOnnx: { version: string; binarySha256: string | null };
    whisperServer: { version: string; binarySha256: string | null };
  };
  models: Record<string, Record<string, string>>;
  notes: string[];
}

const USER_DATA =
  process.env.STT_BENCH_USER_DATA ?? join(homedir(), "Library", "Application Support", "desktop");
const SHERPA_VERSION = "v1.13.8";
const WHISPER_VERSION = "v1.9.2";

function shell(file: string, args: string[]): string {
  try {
    return execFileSync(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unavailable";
  }
}

function sha256OfFile(path: string): string | null {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Every file in a model directory, hashed — the only honest answer to "which weights ran". */
function hashModelDir(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir).sort()) {
    const hash = sha256OfFile(join(dir, entry));
    if (hash) out[entry] = hash;
  }
  return out;
}

export function captureEnvironment(parakeetModelDir?: string): EnvironmentRecord {
  const notes: string[] = [];
  const hardware = shell("sysctl", ["-n", "machdep.cpu.brand_string"]);
  const memoryBytes = Number(shell("sysctl", ["-n", "hw.memsize"]));
  const parakeetName =
    parakeetModelDir ??
    (() => {
      // Read from the app's own source, so this record cannot describe a
      // checkpoint the app does not use.
      const source = join(process.cwd(), "apps/desktop/src/main/transcription/sherpa-process.ts");
      const match = existsSync(source)
        ? /export const PARAKEET_MODEL_DIR = "(.*)";/.exec(readFileSync(source, "utf8"))
        : null;
      if (!match) notes.push("could not read PARAKEET_MODEL_DIR from the app source");
      return match?.[1] ?? "unknown";
    })();

  const models: Record<string, Record<string, string>> = {
    [`parakeet/${parakeetName}`]: hashModelDir(join(USER_DATA, "models", "parakeet", parakeetName)),
  };
  for (const name of ["ggml-large-v3-turbo.bin"]) {
    const hash = sha256OfFile(join(USER_DATA, "models", "whisper", name));
    if (hash) models[`whisper/${name}`] = { [name]: hash };
  }
  const vad = join(USER_DATA, "models", "vad", "ggml-silero-v5.1.2.bin");
  const vadHash = sha256OfFile(vad);
  if (vadHash) models["vad/ggml-silero-v5.1.2.bin"] = { "ggml-silero-v5.1.2.bin": vadHash };
  else notes.push("Silero VAD model not installed: a Whisper run here has no neural gate");

  return {
    capturedAt: new Date().toISOString(),
    machine: {
      model: shell("sysctl", ["-n", "hw.model"]),
      chip: hardware,
      memoryGb: Number.isFinite(memoryBytes) ? Math.round(memoryBytes / 1024 ** 3) : 0,
      os: shell("sw_vers", ["-productVersion"]),
      arch: process.arch,
    },
    tools: {
      bun: process.versions.bun ?? "not bun",
      ffmpeg: shell("ffmpeg", ["-version"]).split("\n")[0] ?? "unavailable",
    },
    engines: {
      sherpaOnnx: {
        version: SHERPA_VERSION,
        binarySha256: sha256OfFile(
          join(
            USER_DATA,
            "runtimes",
            "sherpa-onnx",
            SHERPA_VERSION,
            "bin",
            "sherpa-onnx-offline-websocket-server",
          ),
        ),
      },
      whisperServer: {
        version: WHISPER_VERSION,
        binarySha256: sha256OfFile(
          join(USER_DATA, "runtimes", "whisper-server", WHISPER_VERSION, "whisper-server"),
        ),
      },
    },
    models,
    notes,
  };
}

if (import.meta.main) {
  const at = process.argv.indexOf("--parakeet-model-dir");
  console.log(
    JSON.stringify(captureEnvironment(at === -1 ? undefined : process.argv[at + 1]), null, 2),
  );
}

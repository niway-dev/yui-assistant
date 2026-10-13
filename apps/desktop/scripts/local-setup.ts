import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, copyFile, mkdir, rename, rm, stat, statfs } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { parseArgs, promisify } from "node:util";
import {
  DEFAULT_LLM_MODEL_ID,
  isRunnable,
  llmCatalogEntry,
} from "../src/shared/models/llm-catalog";
import { PARAKEET_CATALOG } from "../src/shared/models/parakeet-catalog";
import { llamaBinaryPath, llamaModelPath } from "../src/main/transcription/runtime-locator";
import { parakeetModelDirectory } from "../src/main/transcription/sherpa-process";
import desktopPackage from "../package.json";
import { electronBinaryStatus } from "./electron-doctor";
import {
  collectSetupArtifacts,
  describeSetupDiskRefusal,
  formatGigabytes,
  planSetupDiskSpace,
} from "./local-setup-disk";

const { values } = parseArgs({
  options: {
    "user-data": { type: "string" },
    "llm-model": { type: "string", default: DEFAULT_LLM_MODEL_ID },
    "llm-file": { type: "string" },
    doctor: { type: "boolean", default: false },
    smoke: { type: "boolean", default: false },
    rebuild: { type: "boolean", default: false },
    "assume-free": { type: "string" },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(`Local macOS arm64 setup (sherpa-onnx/Parakeet + llama.cpp)
Usage: bun run setup:local [--user-data <absolute directory>]
  --llm-model <id>      Default: ${DEFAULT_LLM_MODEL_ID}
  --llm-file <path>     Copy an existing GGUF after checksum verification
  --doctor             Verify installed binaries and model hashes without installing
  --smoke              Also run real transcription and a local streamed answer
  --rebuild            Rebuild both engines while reusing verified weights
  --assume-free <bytes> Pretend the volume has this much free space (exercises the disk-space refusal)
Default user data: ~/Library/Application Support/${desktopPackage.name} (development app)
Quit the desktop app before setup. Downloads resume; existing files are verified.
Setup refuses before any download when the weights still to fetch would not fit.`);
  process.exit(0);
}
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("Local setup currently supports macOS arm64 only.");
}
const userData =
  values["user-data"] ?? join(homedir(), "Library", "Application Support", desktopPackage.name);
if (!isAbsolute(userData)) throw new Error("--user-data must be an absolute path");
const llm = llmCatalogEntry(values["llm-model"]);
if (!llm || !isRunnable(llm) || !llm.source)
  throw new Error("The selected language model has no verified download source");
const assumedFreeBytes = values["assume-free"] === undefined ? null : Number(values["assume-free"]);
if (assumedFreeBytes !== null && (!Number.isInteger(assumedFreeBytes) || assumedFreeBytes < 0))
  throw new Error("--assume-free must be a non-negative integer number of bytes");
const scripts = dirname(fileURLToPath(import.meta.url));

async function run(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolveRun() : reject(new Error(`${command} exited with ${code}`)),
    );
  });
}

async function matches(path: string, bytes: number, sha256: string): Promise<boolean> {
  try {
    if ((await stat(path)).size !== bytes) return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex") === sha256;
}

async function downloadLlm(): Promise<void> {
  if (!llm || !isRunnable(llm) || !llm.source) throw new Error("Missing verified model source");
  const target = llamaModelPath(userData, llm.file);
  if (await matches(target, llm.bytes, llm.sha256)) return;
  try {
    await access(target);
    throw new Error(`Checksum mismatch: ${target}. Move it aside before retrying.`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(dirname(target), { recursive: true });
  const partial = `${target}.partial`;
  if (values["llm-file"]) await copyFile(resolve(values["llm-file"]), partial);
  else if (!(await matches(partial, llm.bytes, llm.sha256))) {
    await run("curl", [
      "--fail",
      "--location",
      "--retry",
      "3",
      "--continue-at",
      "-",
      "--output",
      partial,
      `https://huggingface.co/${llm.source.repository}/resolve/${llm.source.revision}/${llm.file}`,
    ]);
  }
  if (!(await matches(partial, llm.bytes, llm.sha256))) {
    await rm(partial, { force: true });
    throw new Error(`Checksum mismatch for ${llm.file}; the partial was removed.`);
  }
  await rename(partial, target);
}

/**
 * The roadmap's `setup:local` rule: refuse before any network or build work
 * when what is still to fetch would not fit, naming the artifacts, the
 * required and free amounts, and the path (`local-setup-disk.ts`).
 * `userData` must exist for `statfs` to resolve its volume, so this runs
 * right after the directory is created and before the lock.
 */
async function refuseIfArtifactsWouldNotFit(): Promise<void> {
  if (!llm || !isRunnable(llm)) throw new Error("Missing verified model source");
  const artifacts = await collectSetupArtifacts({
    llm,
    llmTarget: llamaModelPath(userData, llm.file),
    llmFromLocalFile: values["llm-file"] !== undefined,
    parakeet: PARAKEET_CATALOG,
    parakeetDirectory: parakeetModelDirectory(userData),
  });
  const freeBytes: number =
    assumedFreeBytes === null
      ? await statfs(userData).then((stats) => stats.bavail * stats.bsize)
      : assumedFreeBytes;
  const plan = planSetupDiskSpace(artifacts, freeBytes);
  if (!plan.fits) throw new Error(describeSetupDiskRefusal(plan, userData));
  if (plan.requiredBytes > 0) {
    console.log(
      `Disk space: ${formatGigabytes(plan.requiredBytes)} needed for ${artifacts.map((a) => a.name).join(", ")}, ${formatGigabytes(freeBytes)} free`,
    );
  }
}

console.log(`User data: ${userData}`);
if (!values.doctor) {
  // mkdir is also the install lock: a second setup cannot race partial files.
  await mkdir(userData, { recursive: true });
  await refuseIfArtifactsWouldNotFit();
  const lock = join(userData, ".local-setup.lock");
  await mkdir(lock).catch(() => {
    throw new Error(
      `Setup lock exists: ${lock}. If no setup is running, remove that empty directory and retry.`,
    );
  });
  try {
    // The transcription engine: a prebuilt sherpa-onnx release plus the
    // Parakeet checkpoint (ADR-0022). Unlike whisper-server it is not built
    // from source, so `--rebuild` does not apply to it.
    await run("bash", [join(scripts, "setup-local-sherpa.sh"), "--user-data", userData]);
    await run("bash", [
      join(scripts, "setup-local-llama.sh"),
      "--user-data",
      userData,
      ...(values.rebuild ? ["--rebuild"] : []),
    ]);
    await downloadLlm();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

let failed = false;
const electron = electronBinaryStatus();
(electron.ok ? console.log : console.error)(electron.message);
if (!electron.ok) failed = true;
for (const [name, path, bytes, sha256] of [
  [llm.id, llamaModelPath(userData, llm.file), llm.bytes, llm.sha256],
] as const) {
  const valid = await matches(path, bytes, sha256);
  console.log(`${valid ? "OK" : "MISSING OR INVALID"}: ${name} — ${path}`);
  if (!valid) failed = true;
}
for (const [name, path, flag] of [
  ["llama-server", llamaBinaryPath(userData), "--version"],
] as const) {
  try {
    await promisify(execFile)(path, [flag], { timeout: 15_000 });
    console.log(`OK: ${name} starts from ${path}`);
  } catch (error) {
    failed = true;
    console.error(`${name}: ${String(error)}`);
  }
}
if (failed) process.exitCode = 1;
else {
  if (values.smoke) {
    const { smokeLocal } = await import("./smoke-local");
    await smokeLocal(userData, "", llm.id);
  }
  console.log(
    "Local artifacts are ready. Start the app, select Local reasoning in Settings, and grant Microphone and Screen Recording permissions. Use a text Ask to test local reasoning.",
  );
}

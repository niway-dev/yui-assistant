import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { parseArgs, promisify } from "node:util";
import { catalogEntry } from "../src/shared/models/catalog";
import {
  DEFAULT_LLM_MODEL_ID,
  isRunnable,
  llmCatalogEntry,
} from "../src/shared/models/llm-catalog";
import {
  DEFAULT_WHISPER_MODEL_ID,
  llamaBinaryPath,
  llamaModelPath,
  whisperBinaryPath,
  whisperModelPath,
} from "../src/main/transcription/runtime-locator";
import desktopPackage from "../package.json";
import { electronBinaryStatus } from "./electron-doctor";

const { values } = parseArgs({
  options: {
    "user-data": { type: "string" },
    "whisper-model": { type: "string", default: DEFAULT_WHISPER_MODEL_ID },
    "llm-model": { type: "string", default: DEFAULT_LLM_MODEL_ID },
    "llm-file": { type: "string" },
    doctor: { type: "boolean", default: false },
    smoke: { type: "boolean", default: false },
    rebuild: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(`Local macOS arm64 setup (Whisper + llama.cpp)
Usage: bun run setup:local [--user-data <absolute directory>]
  --whisper-model <id>  Default: ${DEFAULT_WHISPER_MODEL_ID}
  --llm-model <id>      Default: ${DEFAULT_LLM_MODEL_ID}
  --llm-file <path>     Copy an existing GGUF after checksum verification
  --doctor             Verify installed binaries and model hashes without installing
  --smoke              Also run real transcription and a local streamed answer
  --rebuild            Rebuild both engines while reusing verified weights
Default user data: ~/Library/Application Support/${desktopPackage.name} (development app)
Quit the desktop app before setup. Downloads resume; existing files are verified.`);
  process.exit(0);
}
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("Local setup currently supports macOS arm64 only.");
}
const userData =
  values["user-data"] ?? join(homedir(), "Library", "Application Support", desktopPackage.name);
if (!isAbsolute(userData)) throw new Error("--user-data must be an absolute path");
const whisper = catalogEntry(values["whisper-model"]);
const llm = llmCatalogEntry(values["llm-model"]);
if (!whisper) throw new Error("Unknown Whisper model");
if (!llm || !isRunnable(llm) || !llm.source)
  throw new Error("The selected language model has no verified download source");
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

console.log(`User data: ${userData}`);
if (!values.doctor) {
  // mkdir is also the install lock: a second setup cannot race partial files.
  await mkdir(userData, { recursive: true });
  const lock = join(userData, ".local-setup.lock");
  await mkdir(lock).catch(() => {
    throw new Error(
      `Setup lock exists: ${lock}. If no setup is running, remove that empty directory and retry.`,
    );
  });
  try {
    await run("bash", [
      join(scripts, "setup-local-runtimes.sh"),
      "--user-data",
      userData,
      "--model",
      whisper.id,
      ...(values.rebuild ? ["--rebuild"] : []),
    ]);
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
  [whisper.id, whisperModelPath(userData, whisper.id), whisper.bytes, whisper.sha256],
  [llm.id, llamaModelPath(userData, llm.file), llm.bytes, llm.sha256],
] as const) {
  const valid = await matches(path, bytes, sha256);
  console.log(`${valid ? "OK" : "MISSING OR INVALID"}: ${name} — ${path}`);
  if (!valid) failed = true;
}
for (const [name, path, flag] of [
  ["whisper-server", whisperBinaryPath(userData), "--help"],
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
    await smokeLocal(userData, whisper.id, llm.id);
  }
  console.log(
    "Local artifacts are ready. Start the app, select Local reasoning in Settings, and grant Microphone and Screen Recording permissions. Use a text Ask to test local reasoning.",
  );
}

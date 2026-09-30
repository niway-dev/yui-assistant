import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundledEnginesDirectory } from "./bundled-engines";
import { LLAMA_SERVER_VERSION, llamaBinaryPath } from "./runtime-locator";
import { SHERPA_VERSION, sherpaBinaryPath, sherpaLibraryPath } from "./sherpa-process";

function touch(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "");
}

describe("bundled engines (ADR-0024)", () => {
  const userData = "/user-data";

  it("has no bundled directory without a resources path", () => {
    expect(bundledEnginesDirectory(undefined)).toBeNull();
  });

  it("uses the userData development layout when the app ships no engines", () => {
    const resources = mkdtempSync(join(tmpdir(), "resources-"));

    expect(llamaBinaryPath(userData, resources)).toBe(
      join(userData, "runtimes", "llama-server", LLAMA_SERVER_VERSION, "llama-server"),
    );
    expect(sherpaBinaryPath(userData, resources)).toBe(
      join(
        userData,
        "runtimes",
        "sherpa-onnx",
        SHERPA_VERSION,
        "bin",
        "sherpa-onnx-offline-websocket-server",
      ),
    );
  });

  it("prefers the engines inside the app bundle when they are there", () => {
    const resources = mkdtempSync(join(tmpdir(), "resources-"));
    const llama = join(resources, "engines", "llama-server", "llama-server");
    const sherpa = join(
      resources,
      "engines",
      "sherpa-onnx",
      "bin",
      "sherpa-onnx-offline-websocket-server",
    );
    touch(llama);
    touch(sherpa);

    expect(llamaBinaryPath(userData, resources)).toBe(llama);
    expect(sherpaBinaryPath(userData, resources)).toBe(sherpa);
    expect(sherpaLibraryPath(userData, resources)).toBe(
      join(resources, "engines", "sherpa-onnx", "lib"),
    );
  });
});

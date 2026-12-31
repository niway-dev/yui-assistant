import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SHERPA_VERSION } from "../src/main/transcription/sherpa-process";

// Backlog R05: upstream's websocket server binds 0.0.0.0 with no host option, so
// the shipped binary is built from source with a loopback-only patch. These
// checks keep the pieces that make that true tied together; the live listener
// itself is verified with lsof (see the PR), not here.
const scripts = __dirname;
const read = (path: string): string => readFileSync(path, "utf8");
const patchName = `sherpa-onnx-${SHERPA_VERSION}-loopback.patch`;

describe("sherpa-onnx loopback build (R05)", () => {
  const patch = read(join(scripts, "patches", patchName));

  it("has a patch named for the pinned sherpa-onnx version", () => {
    expect(patch).toContain("offline-websocket-server-impl.cc");
  });

  it("replaces the all-interfaces listen call with a loopback endpoint", () => {
    const removed = patch
      .split("\n")
      .filter((line) => line.startsWith("-") && !line.startsWith("---"));
    const added = patch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"));

    expect(removed.join("\n")).toContain("server_.listen(asio::ip::tcp::v4(), port);");
    expect(added.join("\n")).toContain("asio::ip::address_v4::loopback()");
    expect(added.join("\n")).not.toContain("tcp::v4()");
  });

  it("builds from the pinned tag, applies the patch and records it", () => {
    const build = read(join(scripts, "build-sherpa-from-source.sh"));

    expect(build).toContain(patchName);
    expect(build).toContain(`"$VERSION" == ${SHERPA_VERSION}`);
    expect(build).toMatch(/SHERPA_COMMIT="[0-9a-f]{40}"/);
    expect(build).toContain('git -C "$WORK/source" apply "$PATCH"');
    expect(build).toContain("sherpa-onnx-offline-speaker-diarization");
    expect(build).toContain('"patch": "loopback"');
    expect(build).toContain("patchSha256");
    expect(build).toContain("scriptSha256");
    expect(build).toContain("sherpa_build_reusable");
  });

  it("is the only way setup-local-sherpa.sh obtains the engine", () => {
    const setup = read(join(scripts, "setup-local-sherpa.sh"));

    expect(setup).toContain("build-sherpa-from-source.sh");
    expect(setup).not.toContain("releases/download");
  });

  it("makes staging refuse an engine that is not the loopback build", () => {
    const stage = read(join(scripts, "stage-engines.sh"));

    expect(stage).toContain('"patch": "loopback"');
    expect(stage).toContain("sherpa-onnx/BUILD.json");
  });

  it("keys the release cache on the patch and the build script", () => {
    const workflow = read(
      join(scripts, "..", "..", "..", ".github", "workflows", "release-desktop.yml"),
    );

    expect(workflow).toContain(`apps/desktop/scripts/patches/${patchName}`);
    expect(workflow).toContain("apps/desktop/scripts/build-sherpa-from-source.sh");
    expect(workflow).toContain("apps/desktop/scripts/sherpa-build-reusable.sh");
  });

  describe("reuse guard", () => {
    const dirs: string[] = [];
    afterEach(() => {
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    // Illustrative values; the guard only compares strings.
    const pinned = { commit: "c".repeat(40), patch: "p".repeat(64), script: "s".repeat(64) };
    const install = (
      record: object | null,
      options: { includeDiarization?: boolean } = {},
    ): string => {
      const dir = mkdtempSync(join(tmpdir(), "sherpa-guard-"));
      dirs.push(dir);
      mkdirSync(join(dir, "bin"));
      const server = join(dir, "bin", "sherpa-onnx-offline-websocket-server");
      writeFileSync(server, "#!/bin/sh\n");
      chmodSync(server, 0o755);
      if (options.includeDiarization !== false) {
        const diarizer = join(dir, "bin", "sherpa-onnx-offline-speaker-diarization");
        writeFileSync(diarizer, "#!/bin/sh\n");
        chmodSync(diarizer, 0o755);
      }
      if (record) writeFileSync(join(dir, "BUILD.json"), JSON.stringify(record, null, 1));
      return dir;
    };
    const record = (over: Partial<Record<string, string>> = {}) => ({
      version: SHERPA_VERSION,
      commit: pinned.commit,
      patch: "loopback",
      patchSha256: pinned.patch,
      scriptSha256: pinned.script,
      ...over,
    });
    const reusable = (dir: string): boolean =>
      spawnSync(
        "bash",
        [
          "-c",
          'source "$1"; sherpa_build_reusable "$2" "$3" "$4" "$5"',
          "_",
          join(scripts, "sherpa-build-reusable.sh"),
          dir,
          pinned.commit,
          pinned.patch,
          pinned.script,
        ],
        { encoding: "utf8" },
      ).status === 0;

    it("reuses a build that matches the commit, patch and script", () => {
      expect(reusable(install(record()))).toBe(true);
    });

    it("rebuilds when the pinned commit changed but the patch did not", () => {
      expect(reusable(install(record({ commit: "d".repeat(40) })))).toBe(false);
    });

    it("rebuilds when the build script (flags) changed", () => {
      expect(reusable(install(record({ scriptSha256: "t".repeat(64) })))).toBe(false);
    });

    it("rebuilds when the patch changed", () => {
      expect(reusable(install(record({ patchSha256: "q".repeat(64) })))).toBe(false);
    });

    it("rebuilds an old prebuilt directory without BUILD.json", () => {
      expect(reusable(install(null))).toBe(false);
    });

    it("rebuilds when the offline speaker diarization binary is missing", () => {
      expect(reusable(install(record(), { includeDiarization: false }))).toBe(false);
    });
  });
});

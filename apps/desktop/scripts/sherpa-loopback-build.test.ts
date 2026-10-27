import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
    expect(build).toContain('"patch": "loopback"');
    expect(build).toContain("patchSha256");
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
  });
});

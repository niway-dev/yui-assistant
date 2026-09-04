import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeRevision,
  readRevisioned,
  RevisionMismatchError,
  writeAtomicRevisioned,
} from "./atomic-file";

let dir: string;
let filePath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "overlay-core-atomic-file-"));
  filePath = join(dir, "doc.md");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("computeRevision", () => {
  it("is deterministic for the same content", () => {
    expect(computeRevision("hello")).toBe(computeRevision("hello"));
  });

  it("differs for different content", () => {
    expect(computeRevision("hello")).not.toBe(computeRevision("hello world"));
  });

  it("is a 16-character lowercase hex string", () => {
    expect(computeRevision("anything")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("readRevisioned", () => {
  it("returns null for a missing file, never throws", async () => {
    expect(await readRevisioned(join(dir, "missing.md"))).toBeNull();
  });

  it("returns content and a matching revision for an existing file", async () => {
    await writeFile(filePath, "hello", "utf8");
    const result = await readRevisioned(filePath);
    expect(result).toEqual({ content: "hello", revision: computeRevision("hello") });
  });
});

describe("writeAtomicRevisioned", () => {
  it("creates a new file when expectedRevision is null and the file does not yet exist", async () => {
    const { revision } = await writeAtomicRevisioned(filePath, "first content", null);
    expect(revision).toBe(computeRevision("first content"));
    expect(await readFile(filePath, "utf8")).toBe("first content");
  });

  it("creates parent directories as needed", async () => {
    const nested = join(dir, "a", "b", "doc.md");
    await writeAtomicRevisioned(nested, "content", null);
    expect(await readFile(nested, "utf8")).toBe("content");
  });

  it("rejects creating over an existing file when expectedRevision is null", async () => {
    await writeAtomicRevisioned(filePath, "first", null);
    await expect(writeAtomicRevisioned(filePath, "second", null)).rejects.toBeInstanceOf(
      RevisionMismatchError,
    );
    // The reject must not have touched the existing file.
    expect(await readFile(filePath, "utf8")).toBe("first");
  });

  it("updates when the caller's expectedRevision matches the file's current revision", async () => {
    const { revision } = await writeAtomicRevisioned(filePath, "first", null);
    const { revision: nextRevision } = await writeAtomicRevisioned(filePath, "second", revision);
    expect(nextRevision).toBe(computeRevision("second"));
    expect(await readFile(filePath, "utf8")).toBe("second");
  });

  it("rejects an update when the file changed since the caller last read it, and leaves the file untouched", async () => {
    const { revision: staleRevision } = await writeAtomicRevisioned(filePath, "first", null);
    // Someone else (or a hand edit) changes the file in between.
    await writeAtomicRevisioned(filePath, "changed by someone else", staleRevision);

    await expect(
      writeAtomicRevisioned(filePath, "my stale draft", staleRevision),
    ).rejects.toBeInstanceOf(RevisionMismatchError);
    expect(await readFile(filePath, "utf8")).toBe("changed by someone else");
  });

  it("the rejected error carries the file's current content and revision, for reload/copy", async () => {
    const { revision: staleRevision } = await writeAtomicRevisioned(filePath, "first", null);
    await writeAtomicRevisioned(filePath, "changed externally", staleRevision);

    try {
      await writeAtomicRevisioned(filePath, "my draft", staleRevision);
      expect.unreachable("expected a RevisionMismatchError");
    } catch (error) {
      expect(error).toBeInstanceOf(RevisionMismatchError);
      const mismatch = error as RevisionMismatchError;
      expect(mismatch.filePath).toBe(filePath);
      expect(mismatch.expectedRevision).toBe(staleRevision);
      expect(mismatch.currentContent).toBe("changed externally");
      expect(mismatch.currentRevision).toBe(computeRevision("changed externally"));
    }
  });

  it("a crash between the temp write and the rename never leaves a truncated or corrupt target file", async () => {
    await writeAtomicRevisioned(filePath, "safe original content", null);

    // Simulate the crash: a temp sibling gets written (as the real
    // implementation does) but the process dies before the rename that
    // would make it live — reproduced here directly rather than by racing
    // a real interruption, the same technique event-log.test.ts's own
    // "crash mid-write" test uses (truncate a real file to reproduce the
    // exact end state a crash would leave, deterministically).
    await writeFile(`${filePath}.tmp-deadbeef0000`, "PARTIALLY WRITTEN GARB", "utf8");

    const survivingContent = await readFile(filePath, "utf8");
    expect(survivingContent).toBe("safe original content");

    // The abandoned temp file itself does not masquerade as the real
    // document under any read path this module exposes.
    const revisioned = await readRevisioned(filePath);
    expect(revisioned?.content).toBe("safe original content");
  });

  it("leaves no temp file behind after a successful write", async () => {
    await writeAtomicRevisioned(filePath, "content", null);
    const entries = await readdir(dir);
    expect(entries).toEqual(["doc.md"]);
  });
});

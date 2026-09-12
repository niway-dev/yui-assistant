import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  evidenceRefFor,
  readEvidence,
  writeEvidence,
  type AskEvidenceSnapshot,
} from "./evidence-store";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "evidence-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const snapshot: AskEvidenceSnapshot = {
  version: 1,
  askId: "a1",
  action: "analyze-screen",
  modelId: "m",
  systemPrompt: "sys",
  volatileSuffix: "vol",
  imageRef: "screenshots/x.png",
  toolResults: [],
  locale: "en",
};

describe("evidence store", () => {
  it("writes under evidence/<askId>.json and reads it back byte-identical", async () => {
    await writeEvidence(dir, snapshot);
    expect(evidenceRefFor("a1")).toBe("evidence/a1.json");
    expect(JSON.parse(await readFile(join(dir, "evidence", "a1.json"), "utf8"))).toEqual(snapshot);
    expect(await readEvidence(dir, "a1")).toEqual(snapshot);
  });

  it("returns null for a missing or malformed snapshot", async () => {
    expect(await readEvidence(dir, "nope")).toBeNull();
    await writeEvidence(dir, snapshot);
    await writeFile(join(dir, "evidence", "a1.json"), "{not json", "utf8");
    expect(await readEvidence(dir, "a1")).toBeNull();
  });

  it("rejects an askId that is not a plain token", async () => {
    await expect(readEvidence(dir, "../escape")).resolves.toBeNull();
  });
});

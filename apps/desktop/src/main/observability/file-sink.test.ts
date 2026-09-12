import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_QUEUE, createFileSink, logFileName, pruneOldLogs } from "./file-sink";
import type { LogRecord } from "@shared/types/log";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "logsink-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const record = (event: string): LogRecord => ({
  t: "2026-09-12T00:00:00.000Z",
  level: "info",
  event,
  pid: 1,
  origin: "main",
});

describe("file sink", () => {
  it("names the file by date", () => {
    expect(logFileName(new Date("2026-09-12T23:00:00Z"))).toMatch(
      /^desktop-\d{4}-\d{2}-\d{2}\.jsonl$/,
    );
  });

  it("writes one valid JSON line per record after a flush, and nothing before", async () => {
    const sink = createFileSink(dir);
    sink.write(record("a"));
    sink.write(record("b"));
    expect(await readdir(dir)).toHaveLength(0);
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    const lines = (await readFile(join(dir, file), "utf8")).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => JSON.parse(l).event)).toEqual(["a", "b"]);
    await sink.dispose();
  });

  it("appends across flushes rather than truncating", async () => {
    const sink = createFileSink(dir);
    sink.write(record("first"));
    await sink.flush();
    sink.write(record("second"));
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    expect((await readFile(join(dir, file), "utf8")).trim().split("\n")).toHaveLength(2);
    await sink.dispose();
  });

  it("drops the oldest record past the cap and reports the count once", async () => {
    const sink = createFileSink(dir);
    for (let i = 0; i < MAX_QUEUE + 5; i++) sink.write(record(`e${i}`));
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    const lines = (await readFile(join(dir, file), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines.filter((r) => r.event === "log.dropped")).toHaveLength(1);
    expect(lines.find((r) => r.event === "log.dropped").fields.count).toBe(5);
    expect(lines.some((r) => r.event === "e0")).toBe(false);
    expect(lines.some((r) => r.event === `e${MAX_QUEUE + 4}`)).toBe(true);
    await sink.dispose();
  });

  it("never throws into its caller when the directory cannot be written", async () => {
    const blocked = join(dir, "a-file");
    await writeFile(blocked, "x");
    const sink = createFileSink(join(blocked, "nested"));
    expect(() => sink.write(record("a"))).not.toThrow();
    await expect(sink.flush()).resolves.toBeUndefined();
    await sink.dispose();
  });

  it("writes every other record when one has a circular reference, and reports the failure once", async () => {
    const sink = createFileSink(dir);
    const circular: Record<string, unknown> = {
      t: "2026-09-12T00:00:00.000Z",
      level: "info",
      event: "bad",
      pid: 1,
      origin: "main",
    };
    circular.fields = { self: circular };
    sink.write(record("before"));
    sink.write(circular as unknown as LogRecord);
    sink.write(record("after"));
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    const lines = (await readFile(join(dir, file), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines.some((r) => r.event === "before")).toBe(true);
    expect(lines.some((r) => r.event === "after")).toBe(true);
    expect(lines.some((r) => r.event === "bad")).toBe(false);
    const failure = lines.find((r) => r.event === "log.serialize_failed");
    expect(failure).toBeDefined();
    expect(failure.fields.count).toBe(1);
    await sink.dispose();
  });

  it("flushes what is queued on dispose", async () => {
    const sink = createFileSink(dir);
    sink.write(record("last"));
    await sink.dispose();
    const file = (await readdir(dir))[0]!;
    expect(await readFile(join(dir, file), "utf8")).toContain("last");
  });
});

describe("pruneOldLogs", () => {
  it("deletes files older than the retention window and keeps the rest", async () => {
    await writeFile(join(dir, "desktop-2026-09-01.jsonl"), "");
    await writeFile(join(dir, "desktop-2026-09-11.jsonl"), "");
    await writeFile(join(dir, "not-a-log.txt"), "");
    const removed = await pruneOldLogs(dir, 7, new Date("2026-09-12T00:00:00Z"));
    expect(removed).toEqual(["desktop-2026-09-01.jsonl"]);
    expect((await readdir(dir)).sort()).toEqual(["desktop-2026-09-11.jsonl", "not-a-log.txt"]);
  });

  it("returns an empty list when the directory does not exist", async () => {
    await expect(pruneOldLogs(join(dir, "missing"), 7)).resolves.toEqual([]);
  });
});

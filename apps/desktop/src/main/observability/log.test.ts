import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, log, logError, registerSink, setLogLevel, startTimer } from "./log";
import { MAX_MESSAGE_CHARS } from "./redact";

let collectorCount = 0;

/** Each call registers a sink under its own name — `registerSink` now dedupes by name, so two collectors in one test need distinct ones. */
function collector() {
  const records: LogRecord[] = [];
  collectorCount += 1;
  registerSink({ name: `collector-${collectorCount}`, write: (r) => records.push(r) });
  return records;
}

beforeEach(() => {
  clearSinks();
  setLogLevel("debug");
});
afterEach(() => {
  clearSinks();
});

describe("log", () => {
  it("builds a record with the level, event, pid and an ISO timestamp", () => {
    const records = collector();
    log("info", "ask.started", { action: "assist-me" });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: "info",
      event: "ask.started",
      origin: "main",
      pid: process.pid,
    });
    expect(records[0]!.fields).toEqual({ action: "assist-me" });
    expect(Date.parse(records[0]!.t)).not.toBeNaN();
  });

  it("emits nothing for a record below the active level", () => {
    const records = collector();
    setLogLevel("warn");
    log("info", "ask.started", { action: "assist-me" });
    expect(records).toHaveLength(0);
    log("error", "ask.failed");
    expect(records).toHaveLength(1);
  });

  it("never calls a sink for a record below the active level", () => {
    setLogLevel("warn");
    const write = vi.fn();
    registerSink({ name: "spy", write });
    log("info", "ask.started", { action: "assist-me" });
    expect(write).not.toHaveBeenCalled();
  });

  it("redacts through the same path every sink sees", () => {
    const records = collector();
    log("info", "ask.started", { question: "secret words" });
    expect(JSON.stringify(records[0])).not.toContain("secret words");
    expect(records[0]!.fields!.questionChars).toBe(12);
  });

  it("never lets a throwing sink reach the caller, and still feeds the others", () => {
    const records: LogRecord[] = [];
    registerSink({
      name: "boom",
      write: () => {
        throw new Error("sink is broken");
      },
    });
    registerSink({ name: "ok", write: (r) => records.push(r) });
    expect(() => log("info", "ask.started")).not.toThrow();
    expect(records).toHaveLength(1);
  });

  it("fans out to every registered sink", () => {
    const a = collector();
    const b = collector();
    log("warn", "ask.cancelled");
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
  });

  it("keeps the first sink and ignores a second one registered under the same name", () => {
    const first: LogRecord[] = [];
    const second: LogRecord[] = [];
    registerSink({ name: "file", write: (r) => first.push(r) });
    registerSink({ name: "file", write: (r) => second.push(r) });
    log("info", "app.started");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });
});

describe("logError", () => {
  it("records the message, stack and name under err, with fn as a field", () => {
    const records = collector();
    logError("runAsk", new Error("provider exploded"), { askId: "a1" });
    expect(records[0]).toMatchObject({ level: "error", event: "error" });
    expect(records[0]!.fields).toMatchObject({ fn: "runAsk", askId: "a1" });
    expect(records[0]!.err).toMatchObject({ message: "provider exploded", name: "Error" });
    expect(records[0]!.err!.stack).toContain("provider exploded");
  });

  it("stringifies a non-Error throw", () => {
    const records = collector();
    logError("runAsk", "just a string");
    expect(records[0]!.err).toMatchObject({ message: "just a string" });
    expect(records[0]!.err!.stack).toBeUndefined();
  });

  it("caps a long error message at MAX_MESSAGE_CHARS", () => {
    const records = collector();
    logError("runAsk", new Error("z".repeat(5_000)));
    expect(records[0]!.err!.message.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS + 1);
  });
});

describe("startTimer", () => {
  it("returns elapsed milliseconds as a rounded number", async () => {
    const stop = startTimer();
    await new Promise((r) => setTimeout(r, 12));
    const ms = stop();
    expect(ms).toBeGreaterThanOrEqual(10);
    expect(Number.isInteger(ms)).toBe(true);
  });
});

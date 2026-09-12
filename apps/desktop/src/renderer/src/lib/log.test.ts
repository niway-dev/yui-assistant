import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installGlobalErrorReporting, log, logError } from "./log";

function fakeRecord(): { record: ReturnType<typeof vi.fn> } {
  const record = vi.fn();
  (window as unknown as { api: { log: { record: typeof record } } }).api = {
    log: { record },
  } as never;
  return { record };
}

describe("renderer log", () => {
  it("forwards level, event and fields through window.api.log.record", () => {
    const { record } = fakeRecord();
    log("info", "widget.mounted", { phase: "start" });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      level: "info",
      event: "widget.mounted",
      fields: { phase: "start" },
    });
  });

  it("omits fields entirely when none are given", () => {
    const { record } = fakeRecord();
    log("debug", "widget.tick");
    expect(record).toHaveBeenCalledWith({ level: "debug", event: "widget.tick" });
  });

  it("logError builds an err payload from a real Error, tagged with fn", () => {
    const { record } = fakeRecord();
    logError("SomeComponent", new Error("boom"), { extra: "value" });
    expect(record).toHaveBeenCalledTimes(1);
    const [payload] = record.mock.calls[0]!;
    expect(payload).toMatchObject({
      level: "error",
      event: "error",
      fields: { fn: "SomeComponent", extra: "value" },
    });
    expect(payload.err.message).toBe("boom");
    expect(typeof payload.err.stack).toBe("string");
  });

  it("logError tolerates a non-Error thrown value", () => {
    const { record } = fakeRecord();
    logError("SomeComponent", "not an error object");
    const [payload] = record.mock.calls[0]!;
    expect(payload.err.message).toBe("not an error object");
    expect(payload.err.stack).toBeUndefined();
  });
});

describe("installGlobalErrorReporting", () => {
  let originalOnerror: typeof window.onerror;

  beforeEach(() => {
    originalOnerror = window.onerror;
  });

  afterEach(() => {
    window.onerror = originalOnerror;
  });

  it("reports a window.onerror through logError, once per surface even if called twice", () => {
    const { record } = fakeRecord();
    installGlobalErrorReporting();
    installGlobalErrorReporting();

    window.dispatchEvent(
      Object.assign(new Event("error"), { error: new Error("uncaught"), message: "uncaught" }),
    );

    expect(record).toHaveBeenCalledTimes(1);
    const [payload] = record.mock.calls[0]!;
    expect(payload.level).toBe("error");
    expect(payload.fields.fn).toBe("window.onerror");
  });

  it("reports an unhandledrejection through logError", () => {
    const { record } = fakeRecord();
    installGlobalErrorReporting();

    const event = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(event, "reason", { value: new Error("rejected") });
    window.dispatchEvent(event);

    expect(record).toHaveBeenCalledTimes(1);
    const [payload] = record.mock.calls[0]!;
    expect(payload.level).toBe("error");
    expect(payload.fields.fn).toBe("window.unhandledrejection");
    expect(payload.err.message).toBe("rejected");
  });
});

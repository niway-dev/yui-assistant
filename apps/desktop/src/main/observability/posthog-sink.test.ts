import { describe, expect, it } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { createPostHogSink, type PostHogSinkOptions, type TelemetryClient } from "./posthog-sink";

interface CaptureCall {
  distinctId: string;
  event: string;
  properties: Record<string, unknown>;
}
interface CaptureExceptionCall {
  error: Error;
  distinctId: string;
  properties: Record<string, unknown>;
}

function fakeClient(overrides?: Partial<TelemetryClient>): TelemetryClient & {
  captures: CaptureCall[];
  exceptions: CaptureExceptionCall[];
  shutdownCalls: number[];
} {
  const captures: CaptureCall[] = [];
  const exceptions: CaptureExceptionCall[] = [];
  const shutdownCalls: number[] = [];
  return {
    captures,
    exceptions,
    shutdownCalls,
    capture(input) {
      captures.push(input);
    },
    captureException(error, distinctId, properties) {
      exceptions.push({ error, distinctId, properties });
    },
    async shutdown(timeoutMs) {
      shutdownCalls.push(timeoutMs);
    },
    ...overrides,
  };
}

function record(overrides: Partial<LogRecord>): LogRecord {
  return {
    t: "2026-09-12T00:00:00.000Z",
    level: "info",
    event: "app.started",
    pid: 1,
    origin: "main",
    ...overrides,
  };
}

function makeOptions(
  client: TelemetryClient,
  overrides?: Partial<PostHogSinkOptions>,
): PostHogSinkOptions {
  return {
    client,
    getTelemetryEnabled: () => true,
    getDeviceId: () => "device-123",
    isConfidentialSessionActive: () => false,
    appVersion: "1.2.3",
    platform: "darwin",
    ...overrides,
  };
}

describe("createPostHogSink", () => {
  it("sends nothing when telemetry is off, even for warn, error and an allowlisted info", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client, { getTelemetryEnabled: () => false }));
    sink.write(record({ level: "warn" }));
    sink.write(record({ level: "error", event: "error", err: { message: "boom" } }));
    sink.write(record({ level: "info", event: "app.started" }));
    expect(client.captures).toHaveLength(0);
    expect(client.exceptions).toHaveLength(0);
  });

  it("sends nothing when a confidential session is active, whatever the level", () => {
    const client = fakeClient();
    const sink = createPostHogSink(
      makeOptions(client, { isConfidentialSessionActive: () => true }),
    );
    sink.write(record({ level: "error", event: "error", err: { message: "boom" } }));
    expect(client.captures).toHaveLength(0);
    expect(client.exceptions).toHaveLength(0);
  });

  it("drops debug and non-allowlisted info when enabled and not confidential", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "debug", event: "some.unlisted.event" }));
    sink.write(record({ level: "info", event: "some.unlisted.event" }));
    expect(client.captures).toHaveLength(0);
    expect(client.exceptions).toHaveLength(0);
  });

  it("drops a debug record even when its event happens to be allowlisted", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "debug", event: "app.started" }));
    expect(client.captures).toHaveLength(0);
  });

  it("captures a warn record", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "warn", event: "something.odd" }));
    expect(client.captures).toHaveLength(1);
    expect(client.captures[0]!.event).toBe("something.odd");
  });

  it("routes an error record with err through captureException with the record's message and stack", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        err: { message: "boom", stack: "Error: boom\n  at x", name: "TypeError" },
      }),
    );
    expect(client.exceptions).toHaveLength(1);
    expect(client.captures).toHaveLength(0);
    const call = client.exceptions[0]!;
    expect(call.error.message).toBe("boom");
    expect(call.error.stack).toBe("Error: boom\n  at x");
    expect(call.error.name).toBe("TypeError");
    expect(call.distinctId).toBe("device-123");
  });

  it("captures an allowlisted info record by its event name", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "info", event: "ask.finished" }));
    expect(client.captures).toHaveLength(1);
    expect(client.captures[0]!.event).toBe("ask.finished");
  });

  it("strips profileSlug from properties and adds the fixed property set", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "info",
        event: "ask.finished",
        fields: { profileSlug: "some-slug", durationMs: 42 },
      }),
    );
    const props = client.captures[0]!.properties;
    expect(props).not.toHaveProperty("profileSlug");
    expect(props.durationMs).toBe(42);
    expect(props.product).toBe("invisible-assistant");
    expect(props.surface).toBe("desktop");
    expect(props.appVersion).toBe("1.2.3");
    expect(props.platform).toBe("darwin");
    expect(props.level).toBe("info");
    expect(props.origin).toBe("main");
  });

  it("uses the device id as distinctId", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client, { getDeviceId: () => "abc-device" }));
    sink.write(record({ level: "warn", event: "something.odd" }));
    expect(client.captures[0]!.distinctId).toBe("abc-device");
  });

  it("does not throw out of write when the client's capture throws", () => {
    const client = fakeClient({
      capture: () => {
        throw new Error("network down");
      },
    });
    const sink = createPostHogSink(makeOptions(client));
    expect(() => sink.write(record({ level: "warn", event: "something.odd" }))).not.toThrow();
  });

  it("does not throw out of write when the client's captureException throws", () => {
    const client = fakeClient({
      captureException: () => {
        throw new Error("network down");
      },
    });
    const sink = createPostHogSink(makeOptions(client));
    expect(() =>
      sink.write(record({ level: "error", event: "error", err: { message: "boom" } })),
    ).not.toThrow();
  });

  it("reads getTelemetryEnabled per record, not cached — flipping it off stops the next record", () => {
    const client = fakeClient();
    let enabled = true;
    const sink = createPostHogSink(makeOptions(client, { getTelemetryEnabled: () => enabled }));
    sink.write(record({ level: "warn", event: "one" }));
    expect(client.captures).toHaveLength(1);
    enabled = false;
    sink.write(record({ level: "warn", event: "two" }));
    expect(client.captures).toHaveLength(1);
  });

  it("dispose calls shutdown(2000) and resolves", async () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    await expect(sink.dispose()).resolves.toBeUndefined();
    expect(client.shutdownCalls).toEqual([2000]);
  });

  it("dispose resolves even when shutdown rejects", async () => {
    const client = fakeClient({
      shutdown: async () => {
        throw new Error("network down");
      },
    });
    const sink = createPostHogSink(makeOptions(client));
    await expect(sink.dispose()).resolves.toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import type { LogRecord } from "@shared/types/log";
import {
  createPostHogSink,
  sanitizeStack,
  type PostHogSinkOptions,
  type TelemetryClient,
} from "./posthog-sink";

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

describe("sanitizeStack", () => {
  it("drops the first Name: message line and keeps only at-frame lines", () => {
    const result = sanitizeStack(
      "Error: some secret text\n  at a (/x/y/z.js:1:1)\nnot a frame line",
    );
    expect(result).toBe("at a (z.js:1:1)");
  });

  it("collapses POSIX, Windows and file:// paths to basenames", () => {
    const stack = [
      "Error: boom",
      "  at a (/Users/alice/project/file.js:10:5)",
      "  at b (/opt/app/file.js:5:3)",
      "  at c (C:\\Users\\bob\\project\\file.js:10:5)",
      "  at d (file:///home/carol/project/file.js:3:8)",
    ].join("\n");
    const result = sanitizeStack(stack) ?? "";
    expect(result).not.toContain("alice");
    expect(result).not.toContain("bob");
    expect(result).not.toContain("carol");
    expect(result).not.toContain("/opt/app");
    expect(result).toContain("file.js:10:5");
    expect(result).toContain("file.js:5:3");
    expect(result).toContain("file.js:3:8");
  });

  it("returns undefined for a stack with no parseable frame lines", () => {
    expect(sanitizeStack("not a real stack, just prose")).toBeUndefined();
  });

  it("does not leak a later message line that merely starts with 'at '", () => {
    const result = sanitizeStack("Error: x\nat risk for user alice\n  at real (/x/y/z.js:1:1)");
    expect(result).toBe("at real (z.js:1:1)");
    expect(result).not.toContain("alice");
    expect(result).not.toContain("risk");
  });

  it("strips a space inside a directory segment", () => {
    const result = sanitizeStack("Error: boom\n  at a (/Users/alice/My Documents/file.js:1:1)");
    expect(result).toBe("at a (file.js:1:1)");
    expect(result).not.toContain("My");
    expect(result).not.toContain("Documents");
  });

  it("strips parentheses inside a directory segment", () => {
    const result = sanitizeStack("Error: boom\n  at a (/Users/alice/proj (1)/file.js:1:1)");
    expect(result).toBe("at a (file.js:1:1)");
    expect(result).not.toContain("alice");
    expect(result).not.toContain("(1)");
  });

  it("keeps the first frame when the stack has no Name: message header", () => {
    const result = sanitizeStack("  at a (/x/y/z.js:1:1)\n  at b (/x/y/w.js:2:2)");
    expect(result).toBe("at a (z.js:1:1)\nat b (w.js:2:2)");
  });

  it("collapses a UNC path to a clean basename with no stray backslash", () => {
    const result = sanitizeStack("Error: boom\n  at a (\\\\server\\share\\file.js:1:1)");
    expect(result).toBe("at a (file.js:1:1)");
  });

  it("collapses a Windows drive path to a clean basename", () => {
    const result = sanitizeStack("Error: boom\n  at a (C:\\Users\\bob\\project\\file.js:10:5)");
    expect(result).toBe("at a (file.js:10:5)");
  });

  it("collapses a file:// URL to a clean basename", () => {
    const result = sanitizeStack("Error: boom\n  at a (file:///home/carol/project/file.js:3:8)");
    expect(result).toBe("at a (file.js:3:8)");
  });

  it("returns undefined for an unparseable stack", () => {
    expect(sanitizeStack("totally unparseable garbage\nmore garbage")).toBeUndefined();
  });

  it("drops a frame-shaped line whose function part is free text with punctuation", () => {
    const result = sanitizeStack(
      'Error: boom\n  at some, user\'s: "text" here (/x/y/z.js:1:1)\n  at real (/x/y/z.js:2:2)',
    );
    expect(result).toBe("at real (z.js:2:2)");
    expect(result).not.toContain("user's");
    expect(result).not.toContain("text");
  });

  it("keeps identifier-like function names with new/async prefixes and generic markers", () => {
    const result = sanitizeStack(
      "Error: boom\n  at new Foo (/x/y/z.js:1:1)\n  at async bar (/x/y/z.js:2:2)\n  at Object.<anonymous> (/x/y/z.js:3:3)",
    );
    expect(result).toBe(
      "at new Foo (z.js:1:1)\nat async bar (z.js:2:2)\nat Object.<anonymous> (z.js:3:3)",
    );
  });
});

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

  it("routes an error record with err through captureException with a structural label and name", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        err: {
          message: "boom",
          stack: "Error: boom\n  at x (/Users/alice/app/x.js:1:1)",
          name: "TypeError",
        },
      }),
    );
    expect(client.exceptions).toHaveLength(1);
    expect(client.captures).toHaveLength(0);
    const call = client.exceptions[0]!;
    // `fn` is absent from `fields` here, so the label falls back to the
    // error's own name — never the record's free-text message.
    expect(call.error.message).toBe("TypeError");
    expect(call.error.name).toBe("TypeError");
    expect(call.distinctId).toBe("device-123");
  });

  it("uses the record's fn field as the structural label when present", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        fields: { fn: "ask.run" },
        err: { message: "boom", name: "TypeError" },
      }),
    );
    expect(client.exceptions[0]!.error.message).toBe("ask.run");
  });

  it("never sends the record's free-text error message to the telemetry client", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    const secret = "Zqx-secret-user-9917";
    sink.write(
      record({
        level: "error",
        event: "error",
        err: {
          message: `failed for ${secret}`,
          stack: `Error: failed for ${secret}\n  at handler (/Users/${secret}/app/x.js:1:1)`,
          name: "Error",
        },
      }),
    );
    const call = client.exceptions[0]!;
    const serialised = JSON.stringify({
      message: call.error.message,
      stack: call.error.stack,
      name: call.error.name,
      properties: call.properties,
    });
    expect(serialised).not.toContain(secret);
  });

  it("collapses every stack file path to its basename, POSIX, Windows and file:// alike", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        err: {
          message: "boom",
          name: "Error",
          stack: [
            "Error: boom",
            "  at a (/Users/alice/project/file.js:10:5)",
            "  at b (/opt/app/file.js:5:3)",
            "  at c (C:\\Users\\bob\\project\\file.js:10:5)",
            "  at d (file:///home/carol/project/file.js:3:8)",
          ].join("\n"),
        },
      }),
    );
    const stack = client.exceptions[0]!.error.stack ?? "";
    expect(stack).not.toContain("alice");
    expect(stack).not.toContain("bob");
    expect(stack).not.toContain("carol");
    expect(stack).not.toContain("/opt/app");
    expect(stack).toContain("file.js:10:5");
    expect(stack).toContain("file.js:5:3");
    expect(stack).toContain("file.js:3:8");
  });

  it("drops the first Name: message line of a stack", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        err: {
          message: "boom",
          name: "Error",
          stack: "Error: some free text that must not leave\n  at a (/x/y/z.js:1:1)",
        },
      }),
    );
    const stack = client.exceptions[0]!.error.stack ?? "";
    expect(stack).not.toContain("some free text that must not leave");
  });

  it("sends no stack at all when the stack has no parseable frame lines", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(
      record({
        level: "error",
        event: "error",
        err: { message: "boom", name: "Error", stack: "not a real stack, just prose" },
      }),
    );
    expect(client.exceptions[0]!.error.stack).toBeUndefined();
  });

  it("sends nothing when telemetry is off and a confidential session is active at once", () => {
    const client = fakeClient();
    const sink = createPostHogSink(
      makeOptions(client, {
        getTelemetryEnabled: () => false,
        isConfidentialSessionActive: () => true,
      }),
    );
    sink.write(record({ level: "warn", event: "something.odd" }));
    sink.write(record({ level: "error", event: "error", err: { message: "boom" } }));
    expect(client.captures).toHaveLength(0);
    expect(client.exceptions).toHaveLength(0);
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

  it("marks every capture with $process_person_profile: false so PostHog builds no person profile", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "warn", event: "something.odd" }));
    expect(client.captures[0]!.properties.$process_person_profile).toBe(false);
  });

  it("marks a captureException call with $process_person_profile: false too", () => {
    const client = fakeClient();
    const sink = createPostHogSink(makeOptions(client));
    sink.write(record({ level: "error", event: "error", err: { message: "boom" } }));
    expect(client.exceptions[0]!.properties.$process_person_profile).toBe(false);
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

  it("does not read telemetry settings or the confidential tracker for a record the level/allowlist gate already drops", () => {
    const client = fakeClient();
    let enabledCalls = 0;
    let confidentialCalls = 0;
    const sink = createPostHogSink(
      makeOptions(client, {
        getTelemetryEnabled: () => {
          enabledCalls++;
          return true;
        },
        isConfidentialSessionActive: () => {
          confidentialCalls++;
          return false;
        },
      }),
    );
    sink.write(record({ level: "debug", event: "app.started" }));
    sink.write(record({ level: "info", event: "some.unlisted.event" }));
    expect(enabledCalls).toBe(0);
    expect(confidentialCalls).toBe(0);
    expect(client.captures).toHaveLength(0);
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

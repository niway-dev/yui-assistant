import { EventType, type StreamChunk } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { THINK_UNTERMINATED_CODE, thinkGuardMiddleware } from "./think-guard";

const base = { model: "m", timestamp: 0 };
const content = (delta: string): StreamChunk =>
  ({ ...base, type: EventType.TEXT_MESSAGE_CONTENT, messageId: "msg", delta }) as StreamChunk;
const end = { ...base, type: EventType.TEXT_MESSAGE_END, messageId: "msg" } as StreamChunk;
const finished = {
  ...base,
  type: EventType.RUN_FINISHED,
  runId: "r",
  threadId: "t",
  finishReason: "stop",
} as StreamChunk;

/** Feeds chunks through the middleware's `onChunk` the way `chat()` pipes them. */
async function through(chunks: StreamChunk[]): Promise<StreamChunk[]> {
  const guard = thinkGuardMiddleware();
  const out: StreamChunk[] = [];
  for (const chunk of chunks) {
    const result = await guard.onChunk?.({} as never, chunk);
    if (result === undefined) out.push(chunk);
    else if (result === null) continue;
    else out.push(...(Array.isArray(result) ? result : [result]));
  }
  return out;
}

describe("thinkGuardMiddleware", () => {
  it("flushes a held-back tag prefix before the message ends, not after", async () => {
    const out = await through([content("<"), end, finished]);

    expect(out.map((chunk) => chunk.type)).toEqual([
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.TEXT_MESSAGE_END,
      EventType.RUN_FINISHED,
    ]);
    expect(out[0]).toMatchObject({ delta: "<" });
  });

  it("still flushes at the run's finish when the adapter never ends the message", async () => {
    const out = await through([content("<thi"), finished]);

    expect(out.map((chunk) => chunk.type)).toEqual([
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.RUN_FINISHED,
    ]);
    expect(out[0]).toMatchObject({ delta: "<thi" });
  });

  it("ends a run that stops inside the block with an unterminated error", async () => {
    const out = await through([content("<think>still going"), end, finished]);

    expect(out.at(-1)).toMatchObject({
      type: EventType.RUN_ERROR,
      code: THINK_UNTERMINATED_CODE,
    });
    expect(out.some((chunk) => chunk.type === EventType.TEXT_MESSAGE_CONTENT)).toBe(false);
  });
});

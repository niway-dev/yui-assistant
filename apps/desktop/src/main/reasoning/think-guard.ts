import { EventType, type ChatMiddleware, type StreamChunk } from "@tanstack/ai";

/** The `RUN_ERROR` code a stream that ends inside its `<think>` block finishes with. */
export const THINK_UNTERMINATED_CODE = "think_unterminated";

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

/**
 * Drops a leading `<think>…</think>` block from a streamed answer, as `chat()`
 * middleware so `runChat` only ever accumulates what the person may see. The
 * server starts with `--reasoning off`, so today's Qwen3.5 tiers never produce
 * one; a future catalog model could put its reasoning inline in the content,
 * and it would reach the screen unnoticed. Only a block at the very start is
 * dropped (whitespace before it aside), and the whitespace after its closing
 * tag goes with it. An answer that merely begins with `<` passes through. If
 * the stream ends inside the block, the run ends with a `RUN_ERROR` coded
 * {@link THINK_UNTERMINATED_CODE}: that is no answer.
 *
 * Stateful: build one per request.
 */
export function thinkGuardMiddleware(): ChatMiddleware {
  let state: "undecided" | "thinking" | "trimming" | "passthrough" = "undecided";
  let buffer = "";
  let lastContent: Extract<StreamChunk, { type: "TEXT_MESSAGE_CONTENT" }> | null = null;

  const push = (delta: string): string => {
    if (state === "passthrough") return delta;
    if (state === "trimming") {
      // The whitespace after `</think>` may arrive in a chunk of its own.
      const text = delta.trimStart();
      if (text) state = "passthrough";
      return text;
    }
    buffer += delta;
    if (state === "undecided") {
      const head = buffer.trimStart();
      if (head.startsWith(THINK_OPEN)) {
        state = "thinking";
        buffer = head.slice(THINK_OPEN.length);
      } else if (head.length === 0 || THINK_OPEN.startsWith(head)) {
        return "";
      } else {
        state = "passthrough";
        const text = buffer;
        buffer = "";
        return text;
      }
    }
    const close = buffer.indexOf(THINK_CLOSE);
    if (close === -1) {
      // Keep only a tail that could still become the closing tag.
      buffer = buffer.slice(-(THINK_CLOSE.length - 1));
      return "";
    }
    const text = buffer.slice(close + THINK_CLOSE.length).trimStart();
    state = text ? "passthrough" : "trimming";
    buffer = "";
    return text;
  };

  /** A short answer that was only a prefix of the tag, released as text before `chunk`. */
  const flushBefore = (chunk: StreamChunk): StreamChunk | StreamChunk[] | undefined => {
    const pending = state === "undecided" ? buffer : "";
    buffer = "";
    if (!pending || !lastContent) return;
    return [{ ...lastContent, delta: pending }, chunk];
  };

  return {
    name: "think-guard",
    onChunk: (_ctx, chunk) => {
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) {
        lastContent = chunk;
        const visible = push(chunk.delta);
        return visible ? { ...chunk, delta: visible } : null;
      }
      // Released while the message is still open, so the text belongs to it.
      if (chunk.type === EventType.TEXT_MESSAGE_END) return flushBefore(chunk);
      if (chunk.type !== EventType.RUN_FINISHED) return;
      if (state === "thinking") {
        const message = "The model's reasoning never ended, so it produced no answer.";
        return {
          type: EventType.RUN_ERROR,
          model: chunk.model,
          timestamp: chunk.timestamp,
          message,
          code: THINK_UNTERMINATED_CODE,
          error: { message, code: THINK_UNTERMINATED_CODE },
        };
      }
      // Fallback for an adapter that never ends the message.
      return flushBefore(chunk);
    },
  };
}

import { describe, expect, it } from "vitest";
import { withDeadlines, type DeadlineKind } from "./ask-deadlines";

/**
 * A hand-rolled fake clock, not `vi.useFakeTimers()`, because `withDeadlines`
 * takes its timer functions as plain injected parameters — this harness
 * exercises exactly that seam, and lets a test advance virtual time by
 * calling `advance()` instead of sleeping for real milliseconds.
 */
function fakeClock() {
  let now = 0;
  const pending: Array<{ id: number; at: number; fn: () => void }> = [];
  let nextId = 1;

  const setTimer = ((fn: () => void, ms: number) => {
    const id = nextId++;
    pending.push({ id, at: now + ms, fn });
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  const clearTimer = ((id: unknown) => {
    const index = pending.findIndex((entry) => entry.id === id);
    if (index !== -1) pending.splice(index, 1);
  }) as typeof clearTimeout;

  /** Fires every timer due by `now + ms`, in order, then advances `now`. */
  async function advance(ms: number): Promise<void> {
    now += ms;
    const due = pending.filter((entry) => entry.at <= now).sort((a, b) => a.at - b.at);
    for (const entry of due) {
      const index = pending.indexOf(entry);
      if (index !== -1) pending.splice(index, 1);
      entry.fn();
    }
    // Let any microtasks the fired callbacks scheduled settle before the
    // caller inspects results.
    await Promise.resolve();
    await Promise.resolve();
  }

  return { setTimer, clearTimer, now: () => now, advance };
}

/** A source controlled by the test: `push` yields a value, `end` completes it. */
function controlledSource<T>() {
  const queue: Array<{ done: true } | { done: false; value: T }> = [];
  let waiter: (() => void) | null = null;

  function wake() {
    waiter?.();
    waiter = null;
  }

  const iterable: AsyncIterable<T> = {
    [Symbol.asyncIterator]() {
      return {
        async next(): Promise<IteratorResult<T>> {
          for (;;) {
            const entry = queue.shift();
            if (entry) {
              return entry.done
                ? { done: true, value: undefined }
                : { done: false, value: entry.value };
            }
            await new Promise<void>((resolve) => {
              waiter = resolve;
            });
          }
        },
      };
    },
  };

  return {
    iterable,
    push(value: T) {
      queue.push({ done: false, value });
      wake();
    },
    end() {
      queue.push({ done: true });
      wake();
    },
  };
}

describe("withDeadlines", () => {
  it("fires onTimeout('first-chunk') and ends when the source never yields", async () => {
    const clock = fakeClock();
    const source = controlledSource<string>();
    const timeouts: DeadlineKind[] = [];
    const controller = new AbortController();

    const wrapped = withDeadlines(source.iterable, {
      firstChunkMs: 20,
      overallMs: 100,
      onTimeout: (kind) => timeouts.push(kind),
      signal: controller.signal,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      now: clock.now,
    });

    const items: string[] = [];
    const drain = (async () => {
      for await (const item of wrapped) items.push(item);
    })();

    await clock.advance(20);
    await drain;

    expect(timeouts).toEqual(["first-chunk"]);
    expect(items).toEqual([]);
  });

  it("fires onTimeout('overall') after one item, and the already-yielded item was delivered", async () => {
    const clock = fakeClock();
    const source = controlledSource<string>();
    const timeouts: DeadlineKind[] = [];
    const controller = new AbortController();

    const wrapped = withDeadlines(source.iterable, {
      firstChunkMs: 20,
      overallMs: 100,
      onTimeout: (kind) => timeouts.push(kind),
      signal: controller.signal,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      now: clock.now,
    });

    const items: string[] = [];
    const drain = (async () => {
      for await (const item of wrapped) items.push(item);
    })();

    source.push("chunk-1");
    // Let the race settle and the generator rearm the overall timer before
    // virtual time moves — several microtask turns, since the value travels
    // through the controlled source's waiter, `Promise.race`, and the
    // generator's own `await` before `arm` runs again.
    for (let i = 0; i < 10; i += 1) await Promise.resolve();

    await clock.advance(100);
    await drain;

    expect(timeouts).toEqual(["overall"]);
    expect(items).toEqual(["chunk-1"]);
  });

  it("fires neither timeout and delivers everything when the source completes normally", async () => {
    const clock = fakeClock();
    const source = controlledSource<string>();
    const timeouts: DeadlineKind[] = [];
    const controller = new AbortController();

    const wrapped = withDeadlines(source.iterable, {
      firstChunkMs: 20,
      overallMs: 100,
      onTimeout: (kind) => timeouts.push(kind),
      signal: controller.signal,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      now: clock.now,
    });

    const items: string[] = [];
    const drain = (async () => {
      for await (const item of wrapped) items.push(item);
    })();

    source.push("chunk-1");
    source.push("chunk-2");
    source.end();
    await drain;

    expect(timeouts).toEqual([]);
    expect(items).toEqual(["chunk-1", "chunk-2"]);
  });

  it("ends immediately for an already-aborted signal", async () => {
    const clock = fakeClock();
    const source = controlledSource<string>();
    const timeouts: DeadlineKind[] = [];
    const controller = new AbortController();
    controller.abort();

    const wrapped = withDeadlines(source.iterable, {
      firstChunkMs: 20,
      overallMs: 100,
      onTimeout: (kind) => timeouts.push(kind),
      signal: controller.signal,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      now: clock.now,
    });

    const items: string[] = [];
    for await (const item of wrapped) items.push(item);

    expect(items).toEqual([]);
    expect(timeouts).toEqual([]);
  });
});

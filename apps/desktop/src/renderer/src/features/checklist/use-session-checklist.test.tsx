import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useSessionChecklist } from "./use-session-checklist";

function seed() {
  return installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "acme" },
    profiles: [{ name: "Acme", checklistText: "- one\n- two\n- three\n" }],
  });
}

describe("useSessionChecklist", () => {
  it("is null with no session", () => {
    seed();
    const { result } = renderHook(() => useSessionChecklist(null));

    expect(result.current).toBeNull();
  });

  it("seeds from get() and counts the done items", async () => {
    const state = seed();
    await window.api.checklist.get("s1");
    state.checklists["s1"] = state.checklists["s1"]!.map((item, i) => ({ ...item, done: i === 0 }));

    const { result } = renderHook(() => useSessionChecklist("s1"));

    await waitFor(() => expect(result.current?.total).toBe(3));
    expect(result.current).toMatchObject({ done: 1, total: 3 });
    expect(result.current?.items.map((item) => item.text)).toEqual(["one", "two", "three"]);
  });

  it("follows the broadcast for its own session", async () => {
    seed();
    const { result } = renderHook(() => useSessionChecklist("s1"));
    await waitFor(() => expect(result.current?.total).toBe(3));

    await act(async () => {
      await window.api.checklist.toggle("s1", "p-1");
    });

    expect(result.current?.done).toBe(1);
    await act(async () => {
      await window.api.checklist.add("s1", "extra");
    });
    expect(result.current?.total).toBe(4);
  });

  it("ignores a broadcast for another session", async () => {
    const state = seed();
    const { result } = renderHook(() => useSessionChecklist("s1"));
    await waitFor(() => expect(result.current?.total).toBe(3));

    act(() => state.emitChecklistChanged({ sessionId: "other", items: [] }));

    expect(result.current?.total).toBe(3);
  });

  it("drops a seed that a broadcast has already overtaken", async () => {
    const state = seed();
    let release: (() => void) | undefined;
    const original = window.api.checklist.get;
    window.api.checklist.get = (sessionId: string) =>
      new Promise((resolve) => {
        release = () => void original(sessionId).then(resolve);
      });

    const { result } = renderHook(() => useSessionChecklist("s1"));
    act(() =>
      state.emitChecklistChanged({
        sessionId: "s1",
        items: [{ id: "s-9", text: "fresh", done: true, source: "session" }],
      }),
    );
    await act(async () => {
      release?.();
      await Promise.resolve();
    });

    expect(result.current?.items.map((item) => item.text)).toEqual(["fresh"]);
  });

  it("goes back to null when the session ends", async () => {
    seed();
    const { result, rerender } = renderHook(({ id }) => useSessionChecklist(id), {
      initialProps: { id: "s1" as string | null },
    });
    await waitFor(() => expect(result.current).not.toBeNull());

    rerender({ id: null });

    expect(result.current).toBeNull();
  });
});

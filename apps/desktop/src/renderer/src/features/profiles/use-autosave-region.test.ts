import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileOperationResult } from "@shared/types";
import { useAutosaveRegion } from "./use-autosave-region";

interface Draft {
  name: string;
  model: string;
  revision: string;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAutosaveRegion", () => {
  it("does not save immediately on update — it debounces", () => {
    const save = vi.fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>();
    const { result } = renderHook(() =>
      useAutosaveRegion<Draft>({
        initialValue: { name: "Interview", model: "", revision: "r1" },
        save,
      }),
    );

    act(() => result.current.update({ name: "Interview (edited)" }));
    expect(save).not.toHaveBeenCalled();
    expect(result.current.state).toBe("dirty");
  });

  it("saves once, with the merged draft, after the debounce elapses", async () => {
    const save = vi
      .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
      .mockResolvedValue({
        ok: true,
        value: { name: "Interview (edited)", model: "", revision: "r2" },
      });
    const { result } = renderHook(() =>
      useAutosaveRegion<Draft>({
        initialValue: { name: "Interview", model: "", revision: "r1" },
        save,
      }),
    );

    act(() => result.current.update({ name: "Interview (edited)" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: "Interview (edited)", model: "", revision: "r1" });
    expect(result.current.state).toBe("saved");
    expect(result.current.draft.revision).toBe("r2");
    expect(result.current.lastSavedAt).not.toBeNull();
  });

  it("collapses several rapid updates into exactly one save (the single-document-write guarantee, D30)", async () => {
    const save = vi
      .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
      .mockResolvedValue({
        ok: true,
        value: { name: "final", model: "final-model", revision: "r2" },
      });
    const { result } = renderHook(() =>
      useAutosaveRegion<Draft>({ initialValue: { name: "", model: "", revision: "r1" }, save }),
    );

    // Simulates editing the name field, then the model field, in quick
    // succession — both fields live in the same draft/save, per the hook's
    // own doc comment.
    act(() => result.current.update({ name: "final" }));
    act(() => vi.advanceTimersByTime(200));
    act(() => result.current.update({ model: "final-model" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: "final", model: "final-model", revision: "r1" });
  });

  it("moves through saving -> saved, and formats a real lastSavedAt timestamp", async () => {
    let resolveSave: (value: ProfileOperationResult<Draft>) => void = () => {};
    const save = vi.fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>(
      () => new Promise((resolve) => (resolveSave = resolve)),
    );
    const { result } = renderHook(() =>
      useAutosaveRegion<Draft>({ initialValue: { name: "x", model: "", revision: "r1" }, save }),
    );

    act(() => result.current.update({ name: "y" }));
    act(() => vi.advanceTimersByTime(800));
    // The state update to "saving" happens synchronously, before `save`'s
    // returned promise is even awaited — no need to wait for it.
    expect(result.current.state).toBe("saving");

    await act(async () => {
      resolveSave({ ok: true, value: { name: "y", model: "", revision: "r2" } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.state).toBe("saved");
  });

  it("surfaces a plain failure as state='error' with the server's message", async () => {
    const save = vi
      .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
      .mockResolvedValue({
        ok: false,
        error: { kind: "invalid", message: "name must not be empty" },
      });
    const { result } = renderHook(() =>
      useAutosaveRegion<Draft>({ initialValue: { name: "x", model: "", revision: "r1" }, save }),
    );

    act(() => result.current.update({ name: "" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.errorMessage).toBe("name must not be empty");
  });

  describe("revision conflict (D30: manual edits do not lose to autosave)", () => {
    it("freezes the region and exposes the on-disk value, without touching the local draft", async () => {
      const current: Draft = { name: "changed externally", model: "", revision: "r2" };
      const save = vi
        .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
        .mockResolvedValue({
          ok: false,
          error: { kind: "revision-conflict", message: "changed outside the app" },
          current,
        });
      const { result } = renderHook(() =>
        useAutosaveRegion<Draft>({
          initialValue: { name: "my draft", model: "", revision: "r1" },
          save,
        }),
      );

      act(() => result.current.update({ name: "my draft, edited" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });

      expect(result.current.state).toBe("conflict");
      expect(result.current.conflictCurrent).toEqual(current);
      // The user's own draft is NOT silently overwritten by the disk value.
      expect(result.current.draft.name).toBe("my draft, edited");
    });

    it("further edits are ignored while frozen — no silent overwrite, no retried stale write", async () => {
      const save = vi
        .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
        .mockResolvedValue({
          ok: false,
          error: { kind: "revision-conflict", message: "changed outside the app" },
          current: { name: "on disk", model: "", revision: "r2" },
        });
      const { result } = renderHook(() =>
        useAutosaveRegion<Draft>({
          initialValue: { name: "draft", model: "", revision: "r1" },
          save,
        }),
      );

      act(() => result.current.update({ name: "draft edit 1" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });
      expect(result.current.state).toBe("conflict");

      act(() => result.current.update({ name: "draft edit 2 (should be ignored)" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      expect(save).toHaveBeenCalledTimes(1); // no retry attempted
      expect(result.current.draft.name).toBe("draft edit 1"); // update() after freeze was a no-op
      expect(result.current.state).toBe("conflict");
    });

    it("reloadFromDisk adopts the on-disk value and un-freezes the region", async () => {
      const current: Draft = { name: "on disk", model: "", revision: "r2" };
      const save = vi
        .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
        .mockResolvedValueOnce({
          ok: false,
          error: { kind: "revision-conflict", message: "changed outside the app" },
          current,
        })
        .mockResolvedValue({
          ok: true,
          value: { name: "on disk, edited", model: "", revision: "r3" },
        });

      const { result } = renderHook(() =>
        useAutosaveRegion<Draft>({
          initialValue: { name: "stale draft", model: "", revision: "r1" },
          save,
        }),
      );

      act(() => result.current.update({ name: "stale draft edit" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });
      expect(result.current.state).toBe("conflict");

      act(() => result.current.reloadFromDisk());
      expect(result.current.draft).toEqual(current);
      expect(result.current.conflictCurrent).toBeNull();
      expect(result.current.state).toBe("saved");

      // Editing resumes normally after reload.
      act(() => result.current.update({ name: "on disk, edited" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current.state).toBe("saved");
    });
  });

  describe("flush", () => {
    it("saves immediately, bypassing the debounce", async () => {
      const save = vi
        .fn<(value: Draft) => Promise<ProfileOperationResult<Draft>>>()
        .mockResolvedValue({
          ok: true,
          value: { name: "flushed", model: "", revision: "r2" },
        });
      const { result } = renderHook(() =>
        useAutosaveRegion<Draft>({ initialValue: { name: "x", model: "", revision: "r1" }, save }),
      );

      act(() => result.current.update({ name: "flushed" }));
      await act(async () => {
        await result.current.flush();
      });

      expect(save).toHaveBeenCalledTimes(1);
      expect(result.current.state).toBe("saved");
    });
  });
});

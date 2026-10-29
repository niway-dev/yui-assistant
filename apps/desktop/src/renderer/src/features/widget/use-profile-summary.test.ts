import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useProfileSummary } from "./use-profile-summary";

beforeEach(() => {
  installFakeApi({
    profiles: [
      { name: "Acme", notes: [{ filename: "a.md", content: "A" }] },
      { name: "Beta", notes: [{ filename: "b.md", content: "B" }] },
    ],
  });
});

describe("useProfileSummary notes", () => {
  it("carries the profile's notes and swaps them when the slug changes", async () => {
    const { result, rerender } = renderHook(({ slug }) => useProfileSummary(slug), {
      initialProps: { slug: "acme" },
    });

    await waitFor(() => expect(result.current).toBeTruthy());
    expect(result.current?.notes.map((n) => [n.filename, n.content])).toEqual([["a.md", "A"]]);

    rerender({ slug: "beta" });
    await waitFor(() => expect(result.current?.name).toBe("Beta"));
    expect(result.current?.notes.map((n) => [n.filename, n.content])).toEqual([["b.md", "B"]]);
  });
});

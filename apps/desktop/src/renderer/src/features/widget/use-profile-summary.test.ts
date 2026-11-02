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

describe("useProfileSummary", () => {
  it("counts the profile's documents and follows a slug change", async () => {
    const { result, rerender } = renderHook(({ slug }) => useProfileSummary(slug), {
      initialProps: { slug: "acme" },
    });

    await waitFor(() => expect(result.current).toBeTruthy());
    expect(result.current).toMatchObject({ name: "Acme", documents: 1 });

    rerender({ slug: "beta" });
    await waitFor(() => expect(result.current?.name).toBe("Beta"));
    expect(result.current).toMatchObject({ name: "Beta", documents: 1 });
  });
});

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { TranslatedErrorBoundary } from "./error-boundary";

function Boom(): never {
  throw new Error("render exploded");
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    installFakeApi();
    // React logs the caught error to the console by default; keep test output clean.
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("renders the translated fallback instead of a blank window when a child throws", () => {
    renderWithProviders(
      <TranslatedErrorBoundary>
        <Boom />
      </TranslatedErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This panel stopped responding. Closing and reopening it usually fixes it.",
    );
  });

  it("renders children normally when nothing throws", () => {
    renderWithProviders(
      <TranslatedErrorBoundary>
        <div>all good</div>
      </TranslatedErrorBoundary>,
    );

    expect(screen.getByText("all good")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports the crash exactly once through logError, tagged ErrorBoundary", () => {
    const state = installFakeApi();

    renderWithProviders(
      <TranslatedErrorBoundary>
        <Boom />
      </TranslatedErrorBoundary>,
    );

    expect(state.logRecords).toHaveLength(1);
    const [record] = state.logRecords;
    expect(record).toMatchObject({ level: "error", event: "error" });
    expect(record!.fields?.fn).toBe("ErrorBoundary");
    expect(record!.err?.message).toBe("render exploded");
  });
});

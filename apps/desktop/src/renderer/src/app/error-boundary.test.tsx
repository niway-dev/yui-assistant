import { StrictMode } from "react";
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

  // `main.tsx` mounts the real tree inside `StrictMode`, where React 18 can
  // double-invoke a class component's error path in development — every
  // test here renders under it too, so "reports exactly once" pins what
  // actually ships, not a weaker guarantee a StrictMode-free render would.
  it("renders the translated fallback instead of a blank window when a child throws", () => {
    renderWithProviders(
      <StrictMode>
        <TranslatedErrorBoundary>
          <Boom />
        </TranslatedErrorBoundary>
      </StrictMode>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This panel stopped responding. Closing and reopening it usually fixes it.",
    );
  });

  it("renders children normally when nothing throws", () => {
    renderWithProviders(
      <StrictMode>
        <TranslatedErrorBoundary>
          <div>all good</div>
        </TranslatedErrorBoundary>
      </StrictMode>,
    );

    expect(screen.getByText("all good")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports the crash exactly once through logError, tagged ErrorBoundary, even under StrictMode", () => {
    const state = installFakeApi();

    renderWithProviders(
      <StrictMode>
        <TranslatedErrorBoundary>
          <Boom />
        </TranslatedErrorBoundary>
      </StrictMode>,
    );

    expect(state.logRecords).toHaveLength(1);
    const [record] = state.logRecords;
    expect(record).toMatchObject({ level: "error", event: "error" });
    expect(record!.fields?.fn).toBe("ErrorBoundary");
    expect(record!.err?.message).toBe("render exploded");
  });

  // The component stack is React's own diagnosis of *where* in the tree the
  // crash happened — it must reach the log, not be dropped by the
  // allowlist redactor the way a plain `fields.componentStack` would be.
  it("forwards a record whose err.stack carries both the error's own stack and the component stack", () => {
    const state = installFakeApi();

    renderWithProviders(
      <StrictMode>
        <TranslatedErrorBoundary>
          <Boom />
        </TranslatedErrorBoundary>
      </StrictMode>,
    );

    const [record] = state.logRecords;
    expect(record!.err?.stack).toContain("render exploded");
    expect(record!.err?.stack).toContain("Boom");
  });
});

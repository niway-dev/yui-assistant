import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const magicLink = vi.fn();
const social = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    signIn: { magicLink: (a: unknown) => magicLink(a), social: (a: unknown) => social(a) },
  },
}));

import { useState } from "react";
import { AccountPage } from "../account-page";
import type { AccountMode } from "../copy";

function Harness({
  initial = "signup" as AccountMode,
  next,
  callbackError,
}: {
  initial?: AccountMode;
  next?: string;
  callbackError?: string;
}) {
  const [mode, setMode] = useState<AccountMode>(initial);
  return (
    <AccountPage mode={mode} next={next} callbackError={callbackError} onModeChange={setMode} />
  );
}

const typeEmail = (value: string) =>
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value } });

beforeEach(() => {
  magicLink.mockReset().mockResolvedValue({ data: {}, error: null });
  social.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe("AccountPage", () => {
  it("switches copy between the tabs", () => {
    render(<Harness />);
    expect(screen.getByText("CREATE YOUR ACCOUNT")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("One account.");

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("WELCOME BACK")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sign in toyour account.");
    expect(screen.getByText("Google, Apple or a magic link — no password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send sign-in link" })).toBeInTheDocument();
  });

  it("puts Continue with Google first, in the primary style, and Apple second", () => {
    render(<Harness />);
    const buttons = screen
      .getAllByRole("button")
      .filter((b) => b.className.includes("y-account-social-btn"));
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Continue with Google",
      "Continue with Apple",
    ]);
    expect(buttons[0]).toHaveClass("y-account-social-btn--primary");
    expect(buttons[1]).not.toHaveClass("y-account-social-btn--primary");
  });

  it("disables submit until the email is valid", () => {
    render(<Harness />);
    const submit = within(screen.getByLabelText("Email address").closest("form")!).getByRole(
      "button",
      { name: "Create account" },
    );
    expect(submit).toBeDisabled();
    typeEmail("nope");
    expect(submit).toBeDisabled();
    typeEmail("ana@example.com");
    expect(submit).toBeEnabled();
  });

  it("asks for no plan when signing up", () => {
    render(<Harness />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/License/)).toBeNull();
  });

  it("sends a magic link to the dashboard on sign up and shows the sent state", async () => {
    render(<Harness />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);

    await waitFor(() => expect(screen.getByText("Check your inbox")).toBeInTheDocument());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/dashboard",
      errorCallbackURL: "/login?mode=signup",
    });
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect(screen.getByLabelText("Email address")).toHaveValue("");
  });

  it("uses a plain dashboard callback when signing in", async () => {
    render(<Harness initial="signin" />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() => expect(magicLink).toHaveBeenCalled());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/dashboard",
      errorCallbackURL: "/login",
    });
  });

  it("keeps a same-origin next when signing in", async () => {
    render(<Harness initial="signin" next="/dashboard/macs" />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() => expect(magicLink).toHaveBeenCalled());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/dashboard/macs",
      errorCallbackURL: "/login?next=%2Fdashboard%2Fmacs",
    });
  });

  it("keeps a same-origin next when signing up", async () => {
    render(<Harness next="/dashboard/macs" />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() => expect(magicLink).toHaveBeenCalled());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/dashboard/macs",
      errorCallbackURL: "/login?mode=signup&next=%2Fdashboard%2Fmacs",
    });
  });

  it("calls signIn.social for Apple and Google", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Apple/ }));
    await waitFor(() =>
      expect(social).toHaveBeenCalledWith({
        provider: "apple",
        callbackURL: "/dashboard",
        errorCallbackURL: "/login?mode=signup",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() =>
      expect(social).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: "/dashboard",
        errorCallbackURL: "/login?mode=signup",
      }),
    );
  });

  it("says when a provider has no credentials on the server", async () => {
    social.mockResolvedValue({
      data: null,
      error: { code: "PROVIDER_NOT_FOUND", message: "Provider not found" },
    });
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sign-in with Google isn’t set up yet. Use your email instead.",
    );
  });

  it("explains a sign-in that came back with an error code", () => {
    render(<Harness initial="signin" callbackError="access_denied" />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sign-in was cancelled. Try again, or use another option.",
    );
  });

  it("explains an expired, used or invalid magic link", () => {
    render(<Harness initial="signin" callbackError="INVALID_TOKEN" />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That sign-in link has expired, was already used or isn’t valid.",
    );
  });

  it("never shows an unknown error code from the URL", () => {
    render(<Harness initial="signin" callbackError="Call_support_at_evil.test" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Sign-in didn’t finish. Please try again.");
    expect(alert).not.toHaveTextContent("evil");
  });

  it("clears a callback error when switching tabs", () => {
    render(<Harness initial="signin" callbackError="access_denied" />);
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an inline error when sending fails", async () => {
    magicLink.mockResolvedValue({ data: null, error: { message: "Provider not configured" } });
    render(<Harness />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Provider not configured");
    expect(screen.queryByText("Check your inbox")).toBeNull();

    magicLink.mockRejectedValue(new Error("network"));
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Something went wrong. Please try again.",
      ),
    );
  });
});

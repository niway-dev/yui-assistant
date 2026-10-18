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
}: {
  initial?: AccountMode;
  next?: string;
}) {
  const [mode, setMode] = useState<AccountMode>(initial);
  return <AccountPage mode={mode} next={next} onModeChange={setMode} />;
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
    expect(screen.getByText("START YOUR 14-DAY TRIAL")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("One account.");
    expect(screen.getByText("PLAN")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("WELCOME BACK")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sign in toyour account.");
    expect(screen.getByText("Magic link or Apple — no password")).toBeInTheDocument();
    expect(screen.queryByText("PLAN")).toBeNull();
    expect(screen.getByRole("button", { name: "Send sign-in link" })).toBeInTheDocument();
  });

  it("selects a plan, defaulting to cloud", () => {
    render(<Harness />);
    expect(screen.getByRole("radio", { name: /Yui Cloud/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByRole("radio", { name: /License/ }));
    expect(screen.getByRole("radio", { name: /License/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /Yui Cloud/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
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

  it("sends a magic link with the plan in the callback and shows the sent state", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: /License/ }));
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);

    await waitFor(() => expect(screen.getByText("Check your inbox")).toBeInTheDocument());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/plan?plan=license",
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
    expect(magicLink).toHaveBeenCalledWith({ email: "ana@example.com", callbackURL: "/plan" });
  });

  it("keeps a same-origin next when signing in", async () => {
    render(<Harness initial="signin" next="/activate?user_code=ABCD-EFGH" />);
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() => expect(magicLink).toHaveBeenCalled());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/activate?user_code=ABCD-EFGH",
    });
  });

  it("preselects the plan carried by next and applies it on sign up", async () => {
    render(<Harness next="/plan?plan=license" />);
    expect(screen.getByRole("radio", { name: /License/ })).toHaveAttribute("aria-checked", "true");
    typeEmail("ana@example.com");
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    await waitFor(() => expect(magicLink).toHaveBeenCalled());
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: "/plan?plan=license",
    });
  });

  it("links the logo and Pricing to the landing host", () => {
    render(<Harness />);
    expect(screen.getByRole("link", { name: "Yui home" })).toHaveAttribute(
      "href",
      "https://askyui.app",
    );
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute(
      "href",
      "https://askyui.app/#pricing",
    );
  });

  it("calls signIn.social for Apple and Google", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Apple/ }));
    await waitFor(() =>
      expect(social).toHaveBeenCalledWith({
        provider: "apple",
        callbackURL: "/plan?plan=cloud",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() =>
      expect(social).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: "/plan?plan=cloud",
      }),
    );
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

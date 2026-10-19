import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Session = { user: { email: string } } | null;

const state = {
  session: null as Session,
  isPending: false,
};
const transferUser = vi.fn();
const signOut = vi.fn();
const magicLink = vi.fn();
const social = vi.fn();
const onAuthorized = vi.fn();

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: state.session, isPending: state.isPending }),
    electron: { transferUser: (a: unknown) => transferUser(a) },
    signOut: () => signOut(),
    signIn: { magicLink: (a: unknown) => magicLink(a), social: (a: unknown) => social(a) },
  },
}));

import { desktopAuthPath, desktopDonePath, parseDesktopQuery } from "@/lib/auth/desktop-auth";
import { DesktopAuthPage } from "../desktop-auth-page";

const query = parseDesktopQuery({
  client_id: "yui-desktop",
  state: "Ab3dEf6hIj9lMn2p",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
})!;
const identifier = "aB3dEf6hIj9lMn2pQr5tUv8xYz0AbCdE";

function renderPage(props: { callbackError?: string; query?: typeof query | null } = {}) {
  const { query: q = query, ...rest } = props;
  return render(<DesktopAuthPage query={q} onAuthorized={onAuthorized} {...rest} />);
}

beforeEach(() => {
  state.session = null;
  state.isPending = false;
  onAuthorized.mockReset();
  transferUser.mockReset().mockResolvedValue({
    data: { electron_authorization_code: identifier, redirect: false, url: null },
    error: null,
  });
  signOut.mockReset().mockImplementation(async () => {
    state.session = null;
  });
  magicLink.mockReset().mockResolvedValue({ data: {}, error: null });
  social.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe("/auth/desktop without the app's query", () => {
  it("explains where to start and offers no sign-in", () => {
    renderPage({ query: null });
    expect(screen.getByText("Open this page from the Yui app on your Mac.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    expect(social).not.toHaveBeenCalled();
    expect(transferUser).not.toHaveBeenCalled();
  });
});

describe("signed out", () => {
  it("shows Google first, in the primary style, then Apple, then GitHub, then email", () => {
    renderPage();
    const buttons = screen
      .getAllByRole("button")
      .filter((b) => b.className.includes("y-account-social-btn"));
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Continue with Google",
      "Continue with Apple",
      "Continue with GitHub",
    ]);
    expect(buttons[0]).toHaveClass("y-account-social-btn--primary");
    expect(screen.getByLabelText("Email address")).toBeInTheDocument();
    // One mode: no create/sign-in tabs.
    expect(screen.queryByRole("group", { name: "Account mode" })).toBeNull();
  });

  it("waits for the session before choosing a state", () => {
    state.isPending = true;
    renderPage();
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with Google/ })).toBeNull();
  });

  it.each([
    ["Google", /Continue with Google/, "google"],
    ["Apple", /Continue with Apple/, "apple"],
  ])(
    "carries the app's query through %s, lands on the done page and returns here on error",
    async (_name, label, provider) => {
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: label }));
      await waitFor(() => expect(social).toHaveBeenCalledTimes(1));
      expect(social).toHaveBeenCalledWith({
        provider,
        callbackURL: desktopDonePath(query),
        errorCallbackURL: desktopAuthPath(query),
        fetchOptions: { query },
      });
      // Not the dashboard: the done page is what hands the code to the app.
      expect(social.mock.calls[0]![0].callbackURL).not.toContain("/dashboard");
    },
  );

  it("carries the app's query through the magic link and lands on the done page", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ana@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send sign-in link" }));
    await waitFor(() => expect(magicLink).toHaveBeenCalledTimes(1));
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: desktopDonePath(query),
      errorCallbackURL: desktopAuthPath(query),
      fetchOptions: { query },
    });
    expect(desktopDonePath(query).startsWith("/auth/desktop/done?")).toBe(true);
    expect(desktopAuthPath(query).startsWith("/auth/desktop?")).toBe(true);
    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
  });

  it("shows a failed sign-in's message with the sign-in still available", () => {
    renderPage({ callbackError: "access_denied" });
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in was cancelled");
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();
  });

  it("does not show a raw error code it does not know", () => {
    renderPage({ callbackError: "state_security_mismatch" });
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in didn’t finish");
    expect(screen.queryByText(/state_security_mismatch/)).toBeNull();
  });
});

describe("signed in", () => {
  beforeEach(() => {
    state.session = { user: { email: "ana@example.com" } };
  });

  it("offers Continue as <email> first and Switch account second", () => {
    renderPage();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Continue as ana@example.com",
      "Switch account",
    ]);
    expect(buttons[0]).toHaveClass("y-account-submit");
    expect(transferUser).not.toHaveBeenCalled();
  });

  it("asks the server for a code with the app's query, then moves on to the done page", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    await waitFor(() => expect(transferUser).toHaveBeenCalledTimes(1));
    expect(transferUser).toHaveBeenCalledWith({ fetchOptions: { query } });
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledTimes(1));
  });

  it("shows an error, and does not move on, when the server refuses", async () => {
    transferUser.mockResolvedValue({ data: null, error: { status: 400, statusText: "Bad" } });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t sign in your Mac");
    expect(onAuthorized).not.toHaveBeenCalled();
  });

  it("shows an error, and does not move on, when the request itself fails", async () => {
    transferUser.mockRejectedValue(new TypeError("network"));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t sign in your Mac");
    expect(onAuthorized).not.toHaveBeenCalled();
  });

  it("shows no code on this page: the done page owns that", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    await waitFor(() => expect(onAuthorized).toHaveBeenCalled());
    expect(screen.queryByTestId("desktop-code")).toBeNull();
  });

  it("Switch account signs the browser out and returns to the sign-in, query intact", async () => {
    const { rerender } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    // The session hook now reports no session.
    rerender(<DesktopAuthPage query={{ ...query }} onAuthorized={onAuthorized} />);
    expect(await screen.findByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(social).toHaveBeenCalled());
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ fetchOptions: { query } }));
    expect(transferUser).not.toHaveBeenCalled();
    expect(onAuthorized).not.toHaveBeenCalled();
  });
});

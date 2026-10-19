import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Session = { user: { email: string } } | null;

const state = {
  session: null as Session,
  isPending: false,
  cookieCode: null as string | null,
};
const transferUser = vi.fn();
const signOut = vi.fn();
const ensureElectronRedirect = vi.fn();
const magicLink = vi.fn();
const social = vi.fn();

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: state.session, isPending: state.isPending }),
    electron: {
      getAuthorizationCode: () => state.cookieCode,
      transferUser: (a: unknown) => transferUser(a),
    },
    ensureElectronRedirect: () => ensureElectronRedirect(),
    signOut: () => signOut(),
    signIn: { magicLink: (a: unknown) => magicLink(a), social: (a: unknown) => social(a) },
  },
}));

import { encodeDesktopCode, parseDesktopQuery, desktopAuthPath } from "@/lib/auth/desktop-auth";
import { DesktopAuthPage } from "../desktop-auth-page";

const query = parseDesktopQuery({
  client_id: "yui-desktop",
  state: "Ab3dEf6hIj9lMn2p",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
})!;
const identifier = "aB3dEf6hIj9lMn2pQr5tUv8xYz0AbCdE";
const code = encodeDesktopCode(identifier, query.state);

const replace = vi.fn();
const originalLocation = window.location;

beforeEach(() => {
  replace.mockReset();
  // jsdom cannot navigate; a custom-scheme open must not try.
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, replace },
  });
  state.session = null;
  state.isPending = false;
  state.cookieCode = null;
  transferUser.mockReset().mockResolvedValue({
    data: { electron_authorization_code: identifier, redirect: false, url: null },
    error: null,
  });
  signOut.mockReset().mockImplementation(async () => {
    state.session = null;
  });
  ensureElectronRedirect.mockReset().mockReturnValue(0);
  magicLink.mockReset().mockResolvedValue({ data: {}, error: null });
  social.mockReset().mockResolvedValue({ data: {}, error: null });
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});

afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

describe("/auth/desktop without the app's query", () => {
  it("explains where to start and offers no sign-in", () => {
    render(<DesktopAuthPage query={null} />);
    expect(screen.getByText("Open this page from the Yui app on your Mac.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    expect(social).not.toHaveBeenCalled();
    expect(transferUser).not.toHaveBeenCalled();
  });
});

describe("signed out", () => {
  it("shows Google first, in the primary style, then Apple, then GitHub, then email", () => {
    render(<DesktopAuthPage query={query} />);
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
    render(<DesktopAuthPage query={query} />);
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with Google/ })).toBeNull();
  });

  it.each([
    ["Google", /Continue with Google/, "google"],
    ["Apple", /Continue with Apple/, "apple"],
  ])("carries the app's query through %s", async (_name, label, provider) => {
    render(<DesktopAuthPage query={query} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(social).toHaveBeenCalledTimes(1));
    expect(social).toHaveBeenCalledWith({
      provider,
      callbackURL: desktopAuthPath(query),
      errorCallbackURL: desktopAuthPath(query),
      fetchOptions: { query },
    });
  });

  it("carries the app's query through the magic link, and comes back to the desktop page", async () => {
    render(<DesktopAuthPage query={query} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ana@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send sign-in link" }));
    await waitFor(() => expect(magicLink).toHaveBeenCalledTimes(1));
    expect(magicLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      callbackURL: desktopAuthPath(query),
      errorCallbackURL: desktopAuthPath(query),
      fetchOptions: { query },
    });
    expect(desktopAuthPath(query).startsWith("/auth/desktop?")).toBe(true);
    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
  });

  it("shows a failed sign-in's message with the sign-in still available", () => {
    render(<DesktopAuthPage query={query} callbackError="access_denied" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in was cancelled");
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();
  });
});

describe("signed in", () => {
  beforeEach(() => {
    state.session = { user: { email: "ana@example.com" } };
  });

  it("offers Continue as <email> first and Switch account second", () => {
    render(<DesktopAuthPage query={query} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Continue as ana@example.com",
      "Switch account",
    ]);
    expect(buttons[0]).toHaveClass("y-account-submit");
    expect(transferUser).not.toHaveBeenCalled();
  });

  it("asks the server for a code with the app's query, then shows the done state", async () => {
    render(<DesktopAuthPage query={query} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    await waitFor(() => expect(transferUser).toHaveBeenCalledTimes(1));
    expect(transferUser).toHaveBeenCalledWith({ fetchOptions: { query } });
    expect(
      await screen.findByText("You’re signed in on your Mac. You can close this tab."),
    ).toBeInTheDocument();
  });

  it("shows an error, and no code, when the server refuses", async () => {
    transferUser.mockResolvedValue({ data: null, error: { status: 400, statusText: "Bad" } });
    render(<DesktopAuthPage query={query} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t sign in your Mac");
    expect(screen.queryByTestId("desktop-code")).toBeNull();
  });

  it("Switch account signs the browser out and returns to the sign-in, query intact", async () => {
    const { rerender } = render(<DesktopAuthPage query={query} />);
    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    // The session hook now reports no session.
    rerender(<DesktopAuthPage query={{ ...query }} />);
    expect(await screen.findByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(social).toHaveBeenCalled());
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ fetchOptions: { query } }));
    expect(transferUser).not.toHaveBeenCalled();
  });
});

describe("done", () => {
  it("goes straight to done when the sign-in just issued this attempt's code", () => {
    state.session = { user: { email: "ana@example.com" } };
    state.cookieCode = code;
    render(<DesktopAuthPage query={query} />);
    expect(screen.getByText("You’re signed in on your Mac. You can close this tab.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Continue as/ })).toBeNull();
    expect(transferUser).not.toHaveBeenCalled();
  });

  it("ignores a code that belongs to another attempt", () => {
    state.session = { user: { email: "ana@example.com" } };
    state.cookieCode = encodeDesktopCode(identifier, "some-other-state");
    render(<DesktopAuthPage query={query} />);
    expect(screen.getByRole("button", { name: "Continue as ana@example.com" })).toBeInTheDocument();
  });

  it("shows the exact value the app's client accepts, with Copy, the hint and the dashboard link", async () => {
    state.session = { user: { email: "ana@example.com" } };
    state.cookieCode = code;
    render(<DesktopAuthPage query={query} />);

    const shown = screen.getByTestId("desktop-code").textContent!;
    expect(shown).toBe(code);
    // It is the envelope, not the bare 32-character code.
    expect(shown).not.toBe(identifier);

    expect(screen.getByText("If Yui didn’t open, paste this code in the app.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(code));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("opens the app through the plugin's redirect helper", () => {
    state.session = { user: { email: "ana@example.com" } };
    state.cookieCode = code;
    render(<DesktopAuthPage query={query} />);
    expect(ensureElectronRedirect).toHaveBeenCalled();
  });

  it("builds the same value itself when the browser refused the cookie", async () => {
    state.session = { user: { email: "ana@example.com" } };
    render(<DesktopAuthPage query={query} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue as ana@example.com" }));
    expect((await screen.findByTestId("desktop-code")).textContent).toBe(code);
    expect(replace).toHaveBeenCalledWith(`yui://auth/callback#token=${code}`);
    expect(ensureElectronRedirect).not.toHaveBeenCalled();
  });
});

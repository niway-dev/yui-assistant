import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookie = { value: null as string | null };
const ensureElectronRedirect = vi.fn();

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    electron: { getAuthorizationCode: () => cookie.value },
    // Like the real helper: it opens the app, and deletes the cookie as it does.
    ensureElectronRedirect: () => {
      cookie.value = null;
      return ensureElectronRedirect();
    },
  },
}));

import { desktopCallbackUrl, parseDesktopQuery } from "@/lib/auth/desktop-auth";
import { cookieValue } from "@/lib/auth/__tests__/desktop-cookie";
import { DesktopDonePage } from "../desktop-done-page";

const query = parseDesktopQuery({
  client_id: "yui-desktop",
  state: "Ab3dEf6hIj9lMn2p",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
})!;
const identifier = "aB3dEf6hIj9lMn2pQr5tUv8xYz0AbCdE";
const code = cookieValue(identifier, query.state);

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  cookie.value = null;
  ensureElectronRedirect.mockReset().mockReturnValue(0);
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/auth/desktop/done without the app's query", () => {
  it("explains where to start and never reads the cookie", () => {
    cookie.value = code;
    render(<DesktopDonePage query={null} />);
    expect(screen.getByText("Open this page from the Yui app on your Mac.")).toBeInTheDocument();
    expect(ensureElectronRedirect).not.toHaveBeenCalled();
  });
});

describe("when the cookie is already there", () => {
  beforeEach(() => {
    cookie.value = code;
  });

  it("says it is returning to Yui and hands the app the code through the plugin's helper", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(100);
    expect(screen.getByText("Returning to Yui…")).toBeInTheDocument();
    expect(ensureElectronRedirect).toHaveBeenCalledTimes(1);
    // Nothing manual yet.
    expect(screen.queryByRole("link", { name: "Open Yui" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
  });

  it("shows no code on screen", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(100);
    expect(screen.queryByText(code)).toBeNull();
    expect(screen.queryByTestId("desktop-code")).toBeNull();
  });

  it("offers Open Yui and Copy code after about 4 seconds, with the failed-paste advice", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(100);
    await advance(3_800);
    expect(screen.queryByRole("link", { name: "Open Yui" })).toBeNull();
    await advance(300);
    expect(screen.getByRole("link", { name: "Open Yui" })).toHaveAttribute(
      "href",
      desktopCallbackUrl(code),
    );
    expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
    expect(screen.getByText(/If pasting fails, start again from the app/)).toBeVisible();
  });

  it("copies the cookie's value, kept before the helper deleted the cookie", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(100);
    // The helper has run and the cookie is gone.
    expect(cookie.value).toBeNull();
    await advance(4_000);
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await advance(0);
    // The envelope the app decodes, not the bare 32-character code.
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(code);
    expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith(identifier);
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("does not change what Open Yui points at once the cookie is gone", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(4_200);
    expect(screen.getByRole("link", { name: "Open Yui" })).toHaveAttribute(
      "href",
      `yui://auth/callback#token=${code}`,
    );
  });
});

describe("when the cookie arrives late", () => {
  it("waits, then does the same", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(2_000);
    expect(screen.getByText("Finishing sign-in…")).toBeInTheDocument();
    expect(ensureElectronRedirect).not.toHaveBeenCalled();

    cookie.value = code;
    await advance(100);
    expect(screen.getByText("Returning to Yui…")).toBeInTheDocument();
    expect(ensureElectronRedirect).toHaveBeenCalledTimes(1);
  });

  it("still takes it just inside 10 seconds", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(9_800);
    cookie.value = code;
    await advance(100);
    expect(screen.getByText("Returning to Yui…")).toBeInTheDocument();
  });
});

describe("when there is no code", () => {
  it("says so after 10 seconds, with a way to the dashboard and no manual options", async () => {
    render(<DesktopDonePage query={query} />);
    await advance(9_900);
    expect(screen.queryByText(/No sign-in code here/)).toBeNull();
    await advance(300);
    expect(
      screen.getByText("No sign-in code here — start again from the Yui app."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
    expect(screen.queryByRole("link", { name: "Open Yui" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
    expect(ensureElectronRedirect).not.toHaveBeenCalled();
  });

  it("ignores a cookie that belongs to another attempt", async () => {
    cookie.value = cookieValue(identifier, "some-other-state");
    render(<DesktopDonePage query={query} />);
    await advance(10_300);
    expect(screen.getByText(/No sign-in code here/)).toBeInTheDocument();
    expect(ensureElectronRedirect).not.toHaveBeenCalled();
  });

  it("ignores a cookie that is not a code at all", async () => {
    cookie.value = identifier;
    render(<DesktopDonePage query={query} />);
    await advance(10_300);
    expect(screen.getByText(/No sign-in code here/)).toBeInTheDocument();
  });
});

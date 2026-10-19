import { afterEach, describe, expect, it, vi } from "vitest";
import {
  devConsoleMagicLinkSender,
  isLocalAuthUrl,
  missingEmailProviderMagicLinkSender,
  selectMagicLinkSender,
} from "./magic-link";

const message = {
  email: "ana@example.com",
  url: "https://askyui.app/api/auth/magic-link/verify?token=abc",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isLocalAuthUrl", () => {
  it.each([undefined, "", "http://localhost:3001", "http://127.0.0.1:3001", "http://[::1]:3001"])(
    "treats %j as local",
    (url) => {
      expect(isLocalAuthUrl(url)).toBe(true);
    },
  );

  it.each([
    "https://askyui.app",
    "https://preview.example.workers.dev",
    "http://localhost.evil.example",
    "not a url",
  ])("treats %j as deployed", (url) => {
    expect(isLocalAuthUrl(url)).toBe(false);
  });
});

describe("selectMagicLinkSender", () => {
  it("uses the email sender whenever one is configured, even on a local host", async () => {
    const emailSender = vi.fn(async () => {});

    for (const authUrl of ["https://askyui.app", "http://localhost:3001", undefined]) {
      const sender = selectMagicLinkSender({ emailSender, authUrl });
      expect(sender).toBe(emailSender);
    }
    await selectMagicLinkSender({ emailSender, authUrl: "https://askyui.app" })(message);
    expect(emailSender).toHaveBeenCalledWith(message);
  });

  it("keeps the console sender without a key when the auth URL is unset or local", () => {
    expect(selectMagicLinkSender({ emailSender: undefined, authUrl: undefined })).toBe(
      devConsoleMagicLinkSender,
    );
    expect(
      selectMagicLinkSender({ emailSender: undefined, authUrl: "http://localhost:3001" }),
    ).toBe(devConsoleMagicLinkSender);
    expect(
      selectMagicLinkSender({ emailSender: undefined, authUrl: "http://127.0.0.1:3001" }),
    ).toBe(devConsoleMagicLinkSender);
  });

  it("refuses to send without a key on a deployed host, and never logs the link", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const sender = selectMagicLinkSender({
      emailSender: undefined,
      authUrl: "https://askyui.app",
    });

    expect(sender).toBe(missingEmailProviderMagicLinkSender);
    const error = await sender(message).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("RESEND_API_KEY");
    expect((error as Error).message).not.toContain(message.url);
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});

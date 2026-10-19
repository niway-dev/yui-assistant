import { describe, expect, it, vi } from "vitest";
import { ResendEmailProvider } from "../providers/resend.provider";

const message = {
  to: "ana@example.com",
  from: "Yui <no-reply-yui@updates.niway.dev>",
  subject: "Sign in to Yui",
  html: "<p>hi</p>",
  text: "hi",
};

const API_KEY = "re_test_key_not_real";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ResendEmailProvider", () => {
  it("posts the message to the Resend emails endpoint with a bearer key", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { id: "email_1" }));
    const provider = new ResendEmailProvider(API_KEY, {
      fetch: fetchMock as unknown as typeof fetch,
    });

    await provider.send(message);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      from: message.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  });

  it("throws on a non-2xx response without leaking the key or the message body", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(403, { name: "validation_error", message: "The domain is not verified" }),
    );
    const provider = new ResendEmailProvider(API_KEY, {
      fetch: fetchMock as unknown as typeof fetch,
    });

    const error = await provider.send(message).then(
      () => undefined,
      (e: unknown) => e as Error,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("403");
    expect(error?.message).toContain("The domain is not verified");
    expect(error?.message).not.toContain(API_KEY);
    expect(error?.message).not.toContain(message.html);
  });

  it("throws a generic error when the failure body is not JSON", async () => {
    const fetchMock = vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 }));
    const provider = new ResendEmailProvider(API_KEY, {
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(provider.send(message)).rejects.toThrow(/HTTP 502/);
  });

  it("throws when the network call itself fails, without echoing the cause", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError(`connect failed for Bearer ${API_KEY}`);
    });
    const provider = new ResendEmailProvider(API_KEY, {
      fetch: fetchMock as unknown as typeof fetch,
    });

    const error = await provider.send(message).then(
      () => undefined,
      (e: unknown) => e as Error,
    );

    expect(error?.message).toMatch(/network call did not complete/);
    expect(error?.message).not.toContain(API_KEY);
  });

  it("falls back to the global fetch", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { id: "email_2" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await new ResendEmailProvider(API_KEY).send(message);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

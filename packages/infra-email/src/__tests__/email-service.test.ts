import { describe, expect, it, vi } from "vitest";
import { EmailService } from "../email-service";
import type { EmailMessage, IEmailProvider } from "../providers/email-provider.interface";
import { createSignInLinkSender } from "../sign-in-link-sender";
import { EMAIL_TEMPLATE_VALUES } from "../templates/types";

const from = "Yui <no-reply-yui@updates.niway.dev>";
const url = "https://askyui.app/api/auth/magic-link/verify?token=abc";

function fakeProvider() {
  const sent: EmailMessage[] = [];
  const provider: IEmailProvider = {
    send: vi.fn(async (message: EmailMessage) => {
      sent.push(message);
    }),
  };
  return { provider, sent };
}

describe("EmailService", () => {
  it("sends one message with the sender, recipient, subject, HTML and text", async () => {
    const { provider, sent } = fakeProvider();

    await new EmailService(provider, from).sendEmail(
      EMAIL_TEMPLATE_VALUES.SIGN_IN_LINK,
      "ana@example.com",
      { url, expiresInMinutes: 15 },
    );

    expect(sent).toHaveLength(1);
    const [message] = sent;
    expect(message?.from).toBe(from);
    expect(message?.to).toBe("ana@example.com");
    expect(message?.subject).toBe("Sign in to Yui");
    expect(message?.html).toContain("<html");
    expect(message?.text).toContain(url);
  });

  it("lets a provider failure reach the caller", async () => {
    const provider: IEmailProvider = {
      send: async () => {
        throw new Error("provider down");
      },
    };

    await expect(
      new EmailService(provider, from).sendEmail(
        EMAIL_TEMPLATE_VALUES.SIGN_IN_LINK,
        "ana@example.com",
        { url, expiresInMinutes: 15 },
      ),
    ).rejects.toThrow("provider down");
  });
});

describe("createSignInLinkSender", () => {
  it("turns an auth-library message into a sign-in email with the given expiry", async () => {
    const { provider, sent } = fakeProvider();
    const send = createSignInLinkSender(new EmailService(provider, from), 15);

    await send({ email: "ana@example.com", url });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("ana@example.com");
    expect(sent[0]?.text).toContain(url);
    expect(sent[0]?.text).toContain("15 minutes");
  });
});

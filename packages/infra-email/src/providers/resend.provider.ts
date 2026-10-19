import type { EmailMessage, IEmailProvider } from "./email-provider.interface";

const RESEND_EMAILS_URL = "https://api.resend.com/emails";

/** Longest provider error text we copy into our own error message. */
const MAX_PROVIDER_MESSAGE_LENGTH = 200;

export interface ResendEmailProviderOptions {
  /** Replaces the global `fetch`; used by tests so no real request is made. */
  fetch?: typeof fetch;
}

/**
 * Sends through Resend's REST API with a plain `fetch` call.
 *
 * The `resend` SDK is not used on purpose: this runs on Cloudflare Workers, and one POST does not
 * justify the extra dependency. Error messages never include the API key or the message body, so
 * a failed sign-in email cannot leak the sign-in link into logs.
 */
export class ResendEmailProvider implements IEmailProvider {
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(
    private readonly apiKey: string,
    options: ResendEmailProviderOptions = {},
  ) {
    this.fetchImpl = options.fetch;
  }

  async send(message: EmailMessage): Promise<void> {
    const doFetch = this.fetchImpl ?? fetch;

    let response: Response;
    try {
      response = await doFetch(RESEND_EMAILS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: message.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
    } catch {
      // The underlying error is dropped on purpose: it is not needed to diagnose and it could echo
      // request details.
      throw new Error("Resend request failed: the network call did not complete");
    }

    if (!response.ok) {
      throw new Error(
        `Resend rejected the email (HTTP ${response.status}): ${await readErrorMessage(response)}`,
      );
    }
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "message" in body && typeof body.message === "string") {
      return body.message.slice(0, MAX_PROVIDER_MESSAGE_LENGTH);
    }
  } catch {
    // Not JSON; fall through to the generic text.
  }
  return "no error detail in the response";
}

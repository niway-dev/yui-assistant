/** A fully rendered message, ready for a provider to deliver. */
export interface EmailMessage {
  to: string;
  /** Sender, e.g. `Yui <no-reply-yui@updates.niway.dev>`. */
  from: string;
  subject: string;
  html: string;
  text: string;
}

/** Transport boundary: rendering stays in the service, delivery behind this interface. */
export interface IEmailProvider {
  /** Resolves once the provider accepted the message; rejects when it did not. */
  send(message: EmailMessage): Promise<void>;
}

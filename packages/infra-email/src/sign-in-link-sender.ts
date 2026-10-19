import type { EmailService } from "./email-service";
import { EMAIL_TEMPLATE_VALUES } from "./templates/types";

/**
 * Builds the function the auth library calls with `{ email, url }`. It is structurally the
 * `SendMagicLink` port of `infra-auth`, which infra-email does not import (infra packages do not
 * depend on each other); the server composes the two.
 */
export function createSignInLinkSender(
  service: EmailService,
  expiresInMinutes: number,
): (message: { email: string; url: string }) => Promise<void> {
  return ({ email, url }) =>
    service.sendEmail(EMAIL_TEMPLATE_VALUES.SIGN_IN_LINK, email, { url, expiresInMinutes });
}

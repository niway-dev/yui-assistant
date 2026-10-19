import { z } from "zod";
import { commaSeparatedList } from "./transforms";

/** An env var that may be absent or empty; empty counts as absent. */
const optionalString = z
  .string()
  .optional()
  .transform((val) => (val ? val : undefined));

export const serverEnvSchema = z.object({
  /** Pooled Neon URL — the app runtime connects through it. */
  DATABASE_URL: z.string().min(1),
  CORS_ORIGIN: commaSeparatedList,
  BETTER_AUTH_SECRET: z.string().min(1),
  // Social sign-in. Each provider is enabled only when its id and secret are both set.
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GITHUB_CLIENT_ID: optionalString,
  GITHUB_CLIENT_SECRET: optionalString,
  APPLE_CLIENT_ID: optionalString,
  APPLE_CLIENT_SECRET: optionalString,
  APPLE_APP_BUNDLE_IDENTIFIER: optionalString,
  /**
   * The web origin (scheme and host, no trailing slash) sign-in links and OAuth redirect URIs point
   * at. `apps/server-hono` passes it to better-auth as `baseURL`, and the sign-in email sender uses
   * it to tell a local host from a deployed one (ADR-0056).
   */
  BETTER_AUTH_URL: optionalString,
  // Sign-in email (ADR-0056). Both set: links are emailed through Resend. Neither set: local hosts
  // print the link to the console, any other host refuses to send.
  RESEND_API_KEY: optionalString,
  /** Sender shown to the user, e.g. `Yui <no-reply-yui@updates.niway.dev>`. */
  AUTH_EMAIL_FROM: optionalString,
  /**
   * `enabled` turns on email + password sign-in, for local integration tests only; refused on a
   * deployed host (ADR-0058). Unset everywhere else.
   */
  EMAIL_PASSWORD_AUTH: optionalString,
});

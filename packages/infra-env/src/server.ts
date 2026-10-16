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
  APPLE_CLIENT_ID: optionalString,
  APPLE_CLIENT_SECRET: optionalString,
  APPLE_APP_BUNDLE_IDENTIFIER: optionalString,
});

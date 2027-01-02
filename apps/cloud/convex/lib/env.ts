/**
 * The only file that reads `process.env`.
 *
 * Values are parsed when a request runs, never when a module loads: Convex loads `http.ts` on
 * deploy, and a fresh deployment has no variables yet. `createAuth` therefore loads with a
 * placeholder environment and returns 503 `SERVER_NOT_CONFIGURED` for a request when validation
 * fails.
 */
import { z } from "zod";

const optionalText = z.string().min(1).optional();

const commaList = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== ""),
  );

const rawSchema = z
  .object({
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z
      .url()
      .refine((value) => !/[?#]/.test(value), "must not have a query string or a fragment")
      .refine((value) => {
        if (typeof value !== "string" || !URL.canParse(value)) return false;
        const protocol = new URL(value).protocol;
        return protocol === "http:" || protocol === "https:";
      }, "must be an http or https URL"),
    PROXY_SECRET: z.string().min(32),
    CORS_ORIGIN: commaList,
    GOOGLE_CLIENT_ID: optionalText,
    GOOGLE_CLIENT_SECRET: optionalText,
    GITHUB_CLIENT_ID: optionalText,
    GITHUB_CLIENT_SECRET: optionalText,
    APPLE_CLIENT_ID: optionalText,
    APPLE_CLIENT_SECRET: optionalText,
    APPLE_APP_BUNDLE_IDENTIFIER: optionalText,
    RESEND_API_KEY: optionalText,
    AUTH_EMAIL_FROM: optionalText,
  })
  .superRefine((raw, ctx) => {
    const requirePair = (
      first: string,
      firstValue: string | undefined,
      second: string,
      secondValue: string | undefined,
    ) => {
      if (firstValue && !secondValue) {
        ctx.addIssue({
          code: "custom",
          path: [second],
          message: `required when ${first} is set`,
        });
      }
      if (secondValue && !firstValue) {
        ctx.addIssue({
          code: "custom",
          path: [first],
          message: `required when ${second} is set`,
        });
      }
    };
    requirePair(
      "GOOGLE_CLIENT_ID",
      raw.GOOGLE_CLIENT_ID,
      "GOOGLE_CLIENT_SECRET",
      raw.GOOGLE_CLIENT_SECRET,
    );
    requirePair(
      "GITHUB_CLIENT_ID",
      raw.GITHUB_CLIENT_ID,
      "GITHUB_CLIENT_SECRET",
      raw.GITHUB_CLIENT_SECRET,
    );
    requirePair(
      "APPLE_CLIENT_ID",
      raw.APPLE_CLIENT_ID,
      "APPLE_CLIENT_SECRET",
      raw.APPLE_CLIENT_SECRET,
    );
    requirePair("RESEND_API_KEY", raw.RESEND_API_KEY, "AUTH_EMAIL_FROM", raw.AUTH_EMAIL_FROM);
  });

export interface Env {
  authSecret: string;
  /** Public web origin without a trailing slash: Better Auth's fixed baseURL and email links. */
  betterAuthUrl: string;
  /** Shared secret the `apps/web` proxy sends as `X-Yui-Proxy-Secret`. */
  proxySecret: string;
  corsOrigins: string[];
  google: { clientId: string; clientSecret: string } | null;
  github: { clientId: string; clientSecret: string } | null;
  apple: {
    clientId: string;
    clientSecret: string;
    appBundleIdentifier?: string;
  } | null;
  email: { apiKey: string; from: string } | null;
}

export class ConfigError extends Error {
  constructor(problems: string) {
    super(`invalid deployment variables: ${problems}`);
    this.name = "ConfigError";
  }
}

/** An empty string is an unset variable: a shell `env set NAME` with no input leaves one behind. */
function read(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === "" ? undefined : value.trim();
}

const ADMIN_KIT_SECRET_MIN = 32;

/** Signs Admin Kit tokens. Read lazily at request time so deploy analysis succeeds without env vars. */
export function getAdminKitSecret(): string {
  const value = read(process.env.ADMIN_KIT_SECRET);
  if (!value || value.length < ADMIN_KIT_SECRET_MIN) {
    throw new ConfigError(`ADMIN_KIT_SECRET: must be at least ${ADMIN_KIT_SECRET_MIN} characters`);
  }
  return value;
}

/** Optional operator CLI bearer token (32+ characters, untrimmed check matches Admin Kit). */
export function getAdminKitToken(): string | undefined {
  const raw = process.env.ADMIN_KIT_TOKEN;
  if (!raw || raw !== raw.trim() || raw.length < ADMIN_KIT_SECRET_MIN) return undefined;
  return raw;
}

/** Comma-separated emails authorized as `admin` in Admin Kit when Better Auth has no `role` column. */
export function getAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email !== ""),
  );
}

export function getEnv(): Env {
  const parsed = rawSchema.safeParse({
    BETTER_AUTH_SECRET: read(process.env.BETTER_AUTH_SECRET),
    BETTER_AUTH_URL: read(process.env.BETTER_AUTH_URL),
    PROXY_SECRET: read(process.env.PROXY_SECRET),
    CORS_ORIGIN: read(process.env.CORS_ORIGIN),
    GOOGLE_CLIENT_ID: read(process.env.GOOGLE_CLIENT_ID),
    GOOGLE_CLIENT_SECRET: read(process.env.GOOGLE_CLIENT_SECRET),
    GITHUB_CLIENT_ID: read(process.env.GITHUB_CLIENT_ID),
    GITHUB_CLIENT_SECRET: read(process.env.GITHUB_CLIENT_SECRET),
    APPLE_CLIENT_ID: read(process.env.APPLE_CLIENT_ID),
    APPLE_CLIENT_SECRET: read(process.env.APPLE_CLIENT_SECRET),
    APPLE_APP_BUNDLE_IDENTIFIER: read(process.env.APPLE_APP_BUNDLE_IDENTIFIER),
    RESEND_API_KEY: read(process.env.RESEND_API_KEY),
    AUTH_EMAIL_FROM: read(process.env.AUTH_EMAIL_FROM),
  });
  if (!parsed.success) {
    // Names and reasons only: a Zod issue never carries the value.
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
    );
  }
  const raw = parsed.data;
  return {
    authSecret: raw.BETTER_AUTH_SECRET,
    betterAuthUrl: raw.BETTER_AUTH_URL.replace(/\/+$/, ""),
    proxySecret: raw.PROXY_SECRET,
    corsOrigins: raw.CORS_ORIGIN,
    google:
      raw.GOOGLE_CLIENT_ID && raw.GOOGLE_CLIENT_SECRET
        ? { clientId: raw.GOOGLE_CLIENT_ID, clientSecret: raw.GOOGLE_CLIENT_SECRET }
        : null,
    github:
      raw.GITHUB_CLIENT_ID && raw.GITHUB_CLIENT_SECRET
        ? { clientId: raw.GITHUB_CLIENT_ID, clientSecret: raw.GITHUB_CLIENT_SECRET }
        : null,
    apple:
      raw.APPLE_CLIENT_ID && raw.APPLE_CLIENT_SECRET
        ? {
            clientId: raw.APPLE_CLIENT_ID,
            clientSecret: raw.APPLE_CLIENT_SECRET,
            ...(raw.APPLE_APP_BUNDLE_IDENTIFIER
              ? { appBundleIdentifier: raw.APPLE_APP_BUNDLE_IDENTIFIER }
              : {}),
          }
        : null,
    email:
      raw.RESEND_API_KEY && raw.AUTH_EMAIL_FROM
        ? { apiKey: raw.RESEND_API_KEY, from: raw.AUTH_EMAIL_FROM }
        : null,
  };
}

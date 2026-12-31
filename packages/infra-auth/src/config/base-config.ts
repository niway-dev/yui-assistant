import { db } from "@invisible-assistant/infra-db/client";
import {
  userTable,
  accountTable,
  sessionTable,
  verificationTable,
} from "@invisible-assistant/infra-db/schemas";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { randomBytes, scryptSync } from "node:crypto";
import { accountOptions } from "./account";

/** Website sessions last 30 days, refreshed at most once a day while in use. */
export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 30;

/**
 * The Drizzle tables Better Auth writes, keyed by its model names. `verification` stores
 * magic-link tokens (and OAuth state); without it the magic-link plugin fails at sign-in time,
 * and since 1.7 every auth request fails the adapter's schema check. Exported so the contract
 * test checks this exact map against the models Better Auth expects.
 */
export const authSchema: {
  user: typeof userTable;
  account: typeof accountTable;
  session: typeof sessionTable;
  verification: typeof verificationTable;
} = {
  user: userTable,
  account: accountTable,
  session: sessionTable,
  verification: verificationTable,
};

export const baseConfig: BetterAuthOptions = {
  appName: "Yui",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
  }),
  account: accountOptions,
  session: {
    expiresIn: SESSION_EXPIRES_IN_SECONDS,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 10 * 60, // Cache duration in seconds (10 minutes)
    },
  },
  emailAndPassword: {
    // Off by default (ADR-0058). The server turns it on only for local integration tests,
    // through `emailPasswordSignInEnabled`.
    enabled: false,
    password: {
      /**
       * Hash password using scrypt from node:crypto
       */
      hash: async (password: string): Promise<string> => {
        const salt = randomBytes(16).toString("hex");
        const hash = scryptSync(password, salt, 64).toString("hex");
        return `${salt}:${hash}`;
      },

      /**
       * Verify password against hash
       */
      verify: async ({ hash, password }: { hash: string; password: string }): Promise<boolean> => {
        const [salt, key] = hash.split(":");
        if (!salt || !key) return false;

        const keyBuffer = Buffer.from(key, "hex");
        const hashBuffer = scryptSync(password, salt, 64);
        return keyBuffer.equals(hashBuffer);
      },
      // acording to chatgpt more secure, let's test this later
      // hash: async (password: string): Promise<string> => {
      //   const salt = randomBytes(16); // raw Buffer
      //   const hash = scryptSync(password, salt, 64); // raw Buffer

      //   // Combine them and encode in base64
      //   const combined = Buffer.concat([salt, hash]); // total length: 16 + 64 = 80 bytes
      //   return combined.toString('base64'); // safe to store
      // },

      // verify: async ({
      //   hash: stored,
      //   password,
      // }: {
      //   hash: string;
      //   password: string;
      // }): Promise<boolean> => {
      //   const combined = Buffer.from(stored, 'base64');
      //   const salt = combined.subarray(0, 16); // first 16 bytes
      //   const key = combined.subarray(16); // remaining 64 bytes

      //   const hashBuffer = scryptSync(password, salt, 64);

      //   return timingSafeEqual(key, hashBuffer);
      // },
    },
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: "none",
      secure: true,
      httpOnly: true,
    },
  },
  // plugins: [customSession(getCustomSession)],
  plugins: [],
};

// export const options = {
//   plugins: [customSession(getCustomSession)],
// } satisfies BetterAuthOptions;

import { composeIdentity, type IdentityPort } from "niway-admin-kit";
import { tokenIdentity } from "niway-admin-kit/adapters/token";
import { type ConvexKitCtx, convexIdentity } from "niway-admin-kit-convex";

import { components } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { authComponent } from "./auth";
import { getAdminEmails, getAdminKitToken } from "./lib/env";

type Ctx = ConvexKitCtx<ActionCtx>;

type AuthUser = NonNullable<Awaited<ReturnType<typeof authComponent.safeGetAuthUser>>>;

function toUser(user: AuthUser) {
  const storedRole = (user as { role?: string | null }).role ?? null;
  const email = user.email.trim().toLowerCase();
  const role = storedRole ?? (getAdminEmails().has(email) ? "admin" : null);
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    role,
  };
}

const people = convexIdentity<Ctx>({
  getUser: async (ctx) => {
    const tokenIdentity = await ctx.auth.getUserIdentity();
    if (!tokenIdentity || typeof tokenIdentity.sessionId !== "string") return null;
    const user = await authComponent.safeGetAuthUser(ctx);
    return user ? toUser(user) : null;
  },
  findUserById: async (ctx, id) => {
    const user = await authComponent.getAnyUserById(ctx, id);
    return user ? toUser(user) : null;
  },
  findUserByEmail: async (ctx, email) => {
    const user = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "email", value: email.trim().toLowerCase() }],
    })) as AuthUser | null;
    return user ? toUser(user) : null;
  },
  findUsersByIds: async (ctx, ids) => {
    const users = await Promise.all(ids.map((id) => authComponent.getAnyUserById(ctx, id)));
    return users.filter((u): u is AuthUser => u !== null).map(toUser);
  },
  searchUsers: async (ctx, query, limit) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const result = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "user",
      paginationOpts: { cursor: null, numItems: 200 },
    })) as { page: AuthUser[] };
    return result.page
      .filter(
        (u) =>
          u.email.toLowerCase().includes(needle) || (u.name ?? "").toLowerCase().includes(needle),
      )
      .slice(0, limit)
      .map(toUser);
  },
});

let cachedToken: string | undefined;
let cachedTokenPort: IdentityPort<Ctx> | null = null;

function currentTokenPort(): IdentityPort<Ctx> | null {
  const token = getAdminKitToken();
  if (!token) return null;
  if (token !== cachedToken || !cachedTokenPort) {
    cachedToken = token;
    cachedTokenPort = tokenIdentity<Ctx>({
      tokens: [{ name: "operator", token }],
      request: (ctx) => ctx.request,
    });
  }
  return cachedTokenPort;
}

/**
 * Operator CLI token (`ADMIN_KIT_TOKEN`) evaluated lazily per request so Convex deploy analysis
 * and tests with stubbed env vars both work without reloading the module.
 */
const operatorToken: IdentityPort<Ctx> = {
  id: "token",
  getUser: async (ctx) => {
    const port = currentTokenPort();
    return port ? port.getUser(ctx) : null;
  },
  findUserById: async (ctx, id) => {
    const port = currentTokenPort();
    return port?.findUserById ? port.findUserById(ctx, id) : null;
  },
  findUserByEmail: async (ctx, email) => {
    const port = currentTokenPort();
    return port?.findUserByEmail ? port.findUserByEmail(ctx, email) : null;
  },
};

export const identity = composeIdentity<Ctx>([operatorToken, people]);

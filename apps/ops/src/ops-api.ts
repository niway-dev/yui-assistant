import type { Context, Hono, MiddlewareHandler } from "hono";
import { opsPlanSetInputSchema } from "@invisible-assistant/domain/schemas";
import { isOperatorEmail } from "./access";
import type { AccessClaims } from "./access";
import { isAuthConfigured, makeAuth } from "./auth";
import { YuiCloudApiError, yuiUsersClient } from "./yui-people";
import type { Env } from "./worker";

export type OpsAppEnv = {
  Bindings: Env;
  Variables: { access: AccessClaims; operatorEmail: string };
};
type App = Hono<OpsAppEnv>;

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 128;

const requireOperator: MiddlewareHandler<OpsAppEnv> = async (c, next) => {
  if (!isAuthConfigured(c.env)) {
    return c.json(
      {
        error: "not_configured",
        message: "BETTER_AUTH_SECRET is missing or shorter than 32 characters",
      },
      503,
    );
  }
  let email: string;
  try {
    const session = await makeAuth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "session_required" }, 401);
    email = session.user.email;
  } catch (error) {
    console.error("ops: auth request failed", error instanceof Error ? error.name : "error");
    return c.json({ error: "auth_unavailable", message: "The auth service is unavailable" }, 503);
  }
  if (!isOperatorEmail(c.env, email) || !sameEmail(email, c.get("access").email)) {
    return c.json({ error: "forbidden" }, 403);
  }
  c.set("operatorEmail", email.trim().toLowerCase());
  return next();
};

/** Cookie writes must come from an origin we serve. */
const sameOrigin: MiddlewareHandler<OpsAppEnv> = async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();
  const origin = c.req.header("origin");
  const allowed = new Set([new URL(c.req.url).origin]);
  try {
    allowed.add(new URL(c.env.BETTER_AUTH_URL).origin);
  } catch {
    // An unusable BETTER_AUTH_URL leaves only the request's own origin.
  }
  if (!origin || !allowed.has(origin)) return c.json({ error: "bad_origin" }, 403);
  return next();
};

const invalid = (c: Context<OpsAppEnv>) => c.json({ error: "invalid_request" }, 400);

async function jsonObject(c: Context<OpsAppEnv>): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await c.req.json();
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function apiFailed(c: Context<OpsAppEnv>, error: unknown) {
  if (error instanceof YuiCloudApiError && error.status === 400) {
    return c.json({ error: "invalid_request" }, 400);
  }
  const route = error instanceof YuiCloudApiError ? error.route : "unknown";
  const status = error instanceof YuiCloudApiError ? error.status : 0;
  if (!(error instanceof YuiCloudApiError)) {
    console.error("ops: API request failed", error instanceof Error ? error.name : "error");
  }
  return c.json({ error: "api_failed", route, status }, 502);
}

const notLinked = (c: Context<OpsAppEnv>) => c.json({ error: "api_not_linked" }, 503);

export function registerOpsApi(app: App) {
  app.use("/api/ops/*", requireOperator);
  app.use("/api/ops/*", sameOrigin);

  app.get("/api/ops/people", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const query = c.req.query("query");
    const cursor = c.req.query("cursor");
    if (query !== undefined && query.length > 320) return invalid(c);
    if (cursor !== undefined && (cursor.length === 0 || cursor.length > 2048)) return invalid(c);
    const args: { query?: string; cursor?: string } = {};
    if (query !== undefined && query.trim().length > 0) args.query = query.trim();
    if (cursor !== undefined) args.cursor = cursor;
    try {
      return c.json(await users.listPeople(args));
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.get("/api/ops/people/:id", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const id = c.req.param("id");
    if (!isId(id)) return invalid(c);
    try {
      const result = await users.getPerson(id);
      if (result.person === null) return c.json({ error: "not_found" }, 404);
      return c.json(result);
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.post("/api/ops/people/block", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const body = await jsonObject(c);
    const id = body?.id;
    if (!isId(id)) return invalid(c);
    try {
      return c.json(await users.blockPerson({ id, actorEmail: c.get("operatorEmail") }));
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.post("/api/ops/people/unblock", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const body = await jsonObject(c);
    const id = body?.id;
    if (!isId(id)) return invalid(c);
    try {
      return c.json(await users.unblockPerson({ id, actorEmail: c.get("operatorEmail") }));
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.post("/api/ops/people/plan", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const body = await jsonObject(c);
    const parsed = opsPlanSetInputSchema.safeParse(body);
    if (!parsed.success || !isId(parsed.data.userId)) return invalid(c);
    try {
      return c.json(await users.setPlan({ ...parsed.data, actorEmail: c.get("operatorEmail") }));
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.post("/api/ops/people/plan/clear", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const body = await jsonObject(c);
    const userId = body?.userId;
    if (!isId(userId)) return invalid(c);
    try {
      return c.json(await users.clearPlan({ userId, actorEmail: c.get("operatorEmail") }));
    } catch (error) {
      return apiFailed(c, error);
    }
  });

  app.post("/api/ops/people/devices/revoke", async (c) => {
    const users = yuiUsersClient(c.env);
    if (!users) return notLinked(c);
    const body = await jsonObject(c);
    const userId = body?.userId;
    const deviceId = body?.deviceId;
    if (!isId(userId) || !isId(deviceId)) return invalid(c);
    try {
      return c.json(
        await users.revokeDevice({
          userId,
          deviceId,
          actorEmail: c.get("operatorEmail"),
        }),
      );
    } catch (error) {
      return apiFailed(c, error);
    }
  });
}

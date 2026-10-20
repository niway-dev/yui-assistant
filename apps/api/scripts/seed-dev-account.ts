/**
 * DEV ONLY — gives an existing user a trial plan and two Macs so the account dashboard
 * has data to show. Mac activation from the desktop app does not exist yet; this
 * stands in for it.
 *
 *   bun run seed:dev-account -- you@example.com
 *
 * Sign in on the site first (magic link prints to the server console) so the user
 * exists. Re-running adds two more Macs; revoke them from the dashboard.
 */
import { eq } from "drizzle-orm";
import { trialEndsAtFrom } from "@invisible-assistant/domain/accounts";
import { createDatabaseClient } from "@invisible-assistant/infra-db/client";
import {
  AccountPlanRepository,
  DeviceRepository,
} from "@invisible-assistant/infra-db/repositories";
import { userTable } from "@invisible-assistant/infra-db/schemas";

const DAY_MS = 24 * 60 * 60 * 1000;

const email = process.argv[2];
const databaseUrl = process.env.DATABASE_URL;
if (!email || !databaseUrl) {
  console.error("usage: bun run seed:dev-account -- <email>   (DATABASE_URL from .env)");
  process.exit(1);
}

const db = createDatabaseClient(databaseUrl);
const [user] = await db.select().from(userTable).where(eq(userTable.email, email)).limit(1);
if (!user) {
  console.error(`No user with email ${email}. Sign in on the site first.`);
  process.exit(1);
}

const now = Date.now();
const plans = new AccountPlanRepository(db);
const devices = new DeviceRepository(db);

// Pretend the first Mac was activated 5 days ago: the trial shows 9 days left.
const firstActivation = new Date(now - 5 * DAY_MS);
const plan =
  (await plans.findByUserId(user.id)) ??
  (await plans.create({ userId: user.id, kind: "license", status: "trial" }));
if (plan.trialEndsAt === null) {
  await plans.update(user.id, { trialEndsAt: trialEndsAtFrom(firstActivation) });
}

await devices.create({
  userId: user.id,
  name: "MacBook Pro",
  osVersion: "macOS 26.0",
  appVersion: "1.4.0",
  lastCheckAt: new Date(now - 2 * 60 * 60 * 1000),
  createdAt: firstActivation,
});
await devices.create({
  userId: user.id,
  name: "Mac mini",
  osVersion: "macOS 15.6",
  appVersion: "1.3.2",
  lastCheckAt: new Date(now - 5 * DAY_MS),
  createdAt: firstActivation,
});

console.info(`Seeded ${email}: ${plan.kind} trial plan and 2 Macs (one active, one offline).`);

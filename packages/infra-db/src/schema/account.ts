import { relations, sql } from "drizzle-orm";
import { check, index, integer, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import {
  ACCOUNT_FREE_SESSIONS,
  PLAN_KINDS,
  PLAN_STATUSES,
} from "@invisible-assistant/domain/constants";
import { createTable } from "../utils/table-creator";
import { userTable } from "./auth";

/** One plan per user: License or Yui Cloud, and where it is in its lifecycle. */
export const accountPlanTable = createTable("account_plan", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => userTable.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: PLAN_KINDS }).notNull(),
  status: text("status", { enum: PLAN_STATUSES }).notNull(),
  // Null until the first Mac activation starts the 14-day trial.
  trialEndsAt: timestamp("trial_ends_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

/** A Mac signed in to the user's account. Revoking it (sign out) frees its seat. */
export const deviceTable = createTable(
  "device",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    osVersion: text("os_version").notNull(),
    appVersion: text("app_version").notNull(),
    lastCheckAt: timestamp("last_check_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("device_userId_idx").on(table.userId)],
);

/**
 * A useful session an account spent on any Mac (ADR-0095). Unique (user, claim) makes a
 * retried claim idempotent; unique (user, slot) lets concurrent claims race over slots 1-5
 * with `ON CONFLICT DO NOTHING` instead of a transaction.
 */
export const trialSessionTable = createTable(
  "trial_session",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    claimId: text("claim_id").notNull(),
    slot: integer("slot").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("trialSession_userId_claimId_idx").on(table.userId, table.claimId),
    uniqueIndex("trialSession_userId_slot_idx").on(table.userId, table.slot),
    check(
      "trialSession_slot_check",
      sql.raw(`"${table.slot.name}" between 1 and ${ACCOUNT_FREE_SESSIONS}`),
    ),
  ],
);

export const accountPlanRelations = relations(accountPlanTable, ({ one }) => ({
  user: one(userTable, { fields: [accountPlanTable.userId], references: [userTable.id] }),
}));

export const deviceRelations = relations(deviceTable, ({ one }) => ({
  user: one(userTable, { fields: [deviceTable.userId], references: [userTable.id] }),
}));

export const trialSessionRelations = relations(trialSessionTable, ({ one }) => ({
  user: one(userTable, { fields: [trialSessionTable.userId], references: [userTable.id] }),
}));

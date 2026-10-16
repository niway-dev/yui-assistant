import { relations } from "drizzle-orm";
import { index, text, timestamp } from "drizzle-orm/pg-core";
import { PLAN_KINDS, PLAN_STATUSES } from "@invisible-assistant/domain/constants";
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

export const accountPlanRelations = relations(accountPlanTable, ({ one }) => ({
  user: one(userTable, { fields: [accountPlanTable.userId], references: [userTable.id] }),
}));

export const deviceRelations = relations(deviceTable, ({ one }) => ({
  user: one(userTable, { fields: [deviceTable.userId], references: [userTable.id] }),
}));

import { defineConfig } from "drizzle-kit";
import { MONOREPO_TEMPLATE_TABLE_PREFIX } from "./src/config";

export default defineConfig({
  schema: ["./src/schema", "./src/schema/enums"],
  out: "./src/migrations",
  dialect: "postgresql",
  dbCredentials: {
    // Migrations and schema pushes use the direct (non-pooled) connection; the app runtime
    // uses the pooled DATABASE_URL. Falls back to DATABASE_URL when no direct URL is set.
    url: process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL || "",
  },
  tablesFilter: [`${MONOREPO_TEMPLATE_TABLE_PREFIX}_*`],
});

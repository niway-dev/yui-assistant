import betterAuth from "@convex-dev/better-auth/convex.config";
import { defineApp } from "convex/server";
import adminKit from "niway-admin-kit-convex/convex.config";

const app = defineApp();
app.use(betterAuth);
app.use(adminKit);

export default app;

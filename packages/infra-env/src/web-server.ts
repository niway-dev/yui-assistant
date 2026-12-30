import { z } from "zod";

// The web app proxies all auth + data requests to the backend (the Convex
// HTTP site), so it never runs Better Auth or touches the DB. It needs the
// backend URL to proxy to and the shared secret the backend requires.
export const webServerEnvSchema = z.object({
  VITE_SERVER_URL: z.string().min(1),
  PROXY_SECRET: z.string().min(1),
});

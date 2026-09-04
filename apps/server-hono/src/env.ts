import { env as cfEnv } from "cloudflare:workers";
import { serverEnvSchema } from "@invisible-assistant/infra-env";

export const env = serverEnvSchema.parse(cfEnv);

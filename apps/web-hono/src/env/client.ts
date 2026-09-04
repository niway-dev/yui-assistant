import { webClientEnvSchema } from "@invisible-assistant/infra-env";

export const env = webClientEnvSchema.parse(import.meta.env);

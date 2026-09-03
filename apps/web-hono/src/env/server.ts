import { webServerEnvSchema } from "@invisible-assistant/infra-env";

export const env = webServerEnvSchema.parse(process.env);

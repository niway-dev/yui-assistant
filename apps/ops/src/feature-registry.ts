import type { FeatureRegistry } from "niway-admin-kit/features";

export const featureRegistry = {
  "cloud-sync": { default: false },
} as const satisfies FeatureRegistry;

import type { ObjectProperties } from "../types";

export const EFFORT_LEVELS = { low: "low", medium: "medium", high: "high" } as const;
export type EffortLevel = ObjectProperties<typeof EFFORT_LEVELS>;

export const REQUEST_KINDS = {
  shortAnswer: "shortAnswer",
  explanation: "explanation",
  recap: "recap",
  digest: "digest",
  keyTest: "keyTest",
} as const;
export type RequestKind = ObjectProperties<typeof REQUEST_KINDS>;

/** Default effort per kind of request (ADR-0040/0071). */
export const DEFAULT_EFFORT_BY_REQUEST_KIND: Record<RequestKind, EffortLevel> = {
  shortAnswer: "low",
  explanation: "high",
  recap: "medium",
  digest: "medium",
  keyTest: "low",
};

/** A tunable option a model exposes. Only `effort` exists today. */
export interface ModelOptionDescriptor {
  id: "effort";
  choices: readonly EffortLevel[];
}

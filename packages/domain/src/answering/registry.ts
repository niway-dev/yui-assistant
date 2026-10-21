import type { EffortLevel, ModelOptionDescriptor } from "./options";
import type { NodeStatus } from "./status";
import type { AnswerTier } from "./tiers";
import type { AnswerVendor } from "./vendors";

export interface NodeInfo {
  status: NodeStatus;
  /** i18n key shown when the node is not selectable. */
  messageKey?: string;
  decidedBy: `ADR-${number}` | "dev-override";
}

export interface TierInfo extends NodeInfo {
  order: number;
  vendors: readonly AnswerVendor[];
  labelKey: string;
}

export interface VendorInfo extends NodeInfo {
  tier: AnswerTier;
  credential: "none" | "api-key" | "account";
  models: readonly string[] | "catalog";
  labelKey: string;
}

export interface ModelInfo extends NodeInfo {
  vendor: AnswerVendor;
  source: "catalog" | "custom";
  options: readonly ModelOptionDescriptor[];
  creditWeight?: number;
  /** Omitted when the model id is shown verbatim. */
  labelKey?: string;
}

export const BYOK_MODEL_ID_BY_VENDOR = {
  GEMINI: "gemini-3.8-flash",
  OPENAI: "gpt-6.1-sol",
  ANTHROPIC: "claude-sonnet-5-5",
} as const;

export const ANSWER_TIER_INFO = {
  CLOUD: {
    status: "coming-soon",
    order: 0,
    vendors: ["YUI"],
    labelKey: "answering.tierCloudTitle",
    messageKey: "answering.cloudComingSoon",
    decidedBy: "ADR-0069",
  },
  LOCAL: {
    status: "available",
    order: 1,
    vendors: ["LLAMA_CPP"],
    labelKey: "answering.tierLocalTitle",
    decidedBy: "ADR-0069",
  },
  BYOK: {
    status: "available",
    order: 2,
    vendors: ["GEMINI", "OPENAI", "ANTHROPIC"],
    labelKey: "answering.tierByokTitle",
    decidedBy: "ADR-0069",
  },
} as const satisfies Record<AnswerTier, TierInfo>;

export const ANSWER_VENDOR_INFO = {
  YUI: {
    tier: "CLOUD",
    status: "coming-soon",
    credential: "account",
    models: [],
    labelKey: "answering.vendorYui",
    messageKey: "answering.cloudComingSoon",
    decidedBy: "ADR-0069",
  },
  LLAMA_CPP: {
    tier: "LOCAL",
    status: "available",
    credential: "none",
    models: "catalog",
    labelKey: "answering.vendorLlamaCpp",
    decidedBy: "ADR-0069",
  },
  GEMINI: {
    tier: "BYOK",
    status: "available",
    credential: "api-key",
    models: [BYOK_MODEL_ID_BY_VENDOR.GEMINI],
    labelKey: "answering.vendorGemini",
    decidedBy: "ADR-0069",
  },
  OPENAI: {
    tier: "BYOK",
    status: "available",
    credential: "api-key",
    models: [BYOK_MODEL_ID_BY_VENDOR.OPENAI],
    labelKey: "answering.vendorOpenai",
    decidedBy: "ADR-0069",
  },
  ANTHROPIC: {
    tier: "BYOK",
    status: "available",
    credential: "api-key",
    models: [BYOK_MODEL_ID_BY_VENDOR.ANTHROPIC],
    labelKey: "answering.vendorAnthropic",
    decidedBy: "ADR-0069",
  },
} as const satisfies Record<AnswerVendor, VendorInfo>;

const EFFORT_OPTION = {
  id: "effort",
  choices: ["low", "medium", "high"] satisfies readonly EffortLevel[],
} as const;

export const ANSWER_MODEL_INFO = {
  [BYOK_MODEL_ID_BY_VENDOR.GEMINI]: {
    vendor: "GEMINI",
    source: "catalog",
    options: [EFFORT_OPTION],
    status: "available",
    decidedBy: "ADR-0069",
  },
  [BYOK_MODEL_ID_BY_VENDOR.OPENAI]: {
    vendor: "OPENAI",
    source: "catalog",
    options: [EFFORT_OPTION],
    status: "available",
    decidedBy: "ADR-0069",
  },
  [BYOK_MODEL_ID_BY_VENDOR.ANTHROPIC]: {
    vendor: "ANTHROPIC",
    source: "catalog",
    options: [EFFORT_OPTION],
    status: "available",
    decidedBy: "ADR-0069",
  },
} as const satisfies Record<string, ModelInfo>;

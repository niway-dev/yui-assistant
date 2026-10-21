import {
  DEFAULT_EFFORT_BY_REQUEST_KIND,
  type EffortLevel,
  type ModelOptionDescriptor,
  type RequestKind,
} from "./options";
import {
  defaultAnswerPreferences,
  type AnswerPreferences,
  type AnswerSelection,
} from "./preferences";
import {
  ANSWER_MODEL_INFO,
  ANSWER_TIER_INFO,
  ANSWER_VENDOR_INFO,
  type ModelInfo,
  type NodeInfo,
  type TierInfo,
  type VendorInfo,
} from "./registry";
import { NODE_STATUSES, isNodeStatus, isSelectable, type NodeStatus } from "./status";
import { ANSWER_TIERS, type AnswerTier } from "./tiers";
import type { AnswerVendor } from "./vendors";

/** Placeholder until ADR-0070's gateway exists: nothing restricts cloud access yet. */
export interface Entitlement {
  cloud: "unrestricted";
}
export const ENTITLEMENT_UNRESTRICTED: Entitlement = { cloud: "unrestricted" };

export type TierStatusOverride = Partial<Record<AnswerTier, NodeStatus>>;

/**
 * Parses a dev override such as `"cloud:available,byok:disabled"`. The tier name is matched
 * case-insensitively against the `ANSWER_TIERS` keys. Malformed, unknown-tier or
 * unknown-status entries are skipped. Never throws.
 */
export function parseTierOverrides(value: string | undefined): TierStatusOverride {
  const overrides: TierStatusOverride = {};
  if (!value) return overrides;
  const tiersByKey = new Map<string, AnswerTier>(
    Object.entries(ANSWER_TIERS).map(([key, tier]) => [key.toLowerCase(), tier]),
  );
  for (const entry of value.split(",")) {
    const [rawTier, rawStatus, ...rest] = entry.split(":").map((part) => part.trim());
    if (rest.length > 0 || rawTier === undefined || rawStatus === undefined) continue;
    const tier = tiersByKey.get(rawTier.toLowerCase());
    if (tier === undefined || !isNodeStatus(rawStatus)) continue;
    overrides[tier] = rawStatus;
  }
  return overrides;
}

export interface ModelNode {
  id: string;
  status: NodeStatus;
  messageKey?: string;
  options: readonly ModelOptionDescriptor[];
  source: "catalog" | "custom";
}

export interface VendorNode {
  id: AnswerVendor;
  status: NodeStatus;
  messageKey?: string;
  credential: VendorInfo["credential"];
  labelKey: string;
  /** `"catalog"`: the desktop's local model catalog owns the list; the tree never names ids. */
  models: readonly ModelNode[] | "catalog";
}

export interface TierNode {
  id: AnswerTier;
  status: NodeStatus;
  messageKey?: string;
  labelKey: string;
  order: number;
  vendors: readonly VendorNode[];
  decidedBy: NodeInfo["decidedBy"];
}

export interface AnsweringTree {
  /** Ordered by `order`. */
  tiers: readonly TierNode[];
  /** The stored choice, untouched. */
  selected: AnswerSelection;
  /** What actually answers: `selected` when allowed, else the LOCAL default. */
  effective: AnswerSelection;
}

function withMessageKey<T extends object>(node: T, messageKey: string | undefined): T {
  return messageKey === undefined ? node : { ...node, messageKey };
}

function modelNode(id: string): ModelNode {
  const info: ModelInfo | undefined = (ANSWER_MODEL_INFO as Record<string, ModelInfo>)[id];
  if (info === undefined) {
    return { id, status: NODE_STATUSES.disabled, options: [], source: "custom" };
  }
  return withMessageKey(
    { id, status: info.status, options: info.options, source: info.source },
    info.messageKey,
  );
}

function vendorNode(id: AnswerVendor): VendorNode {
  const info: VendorInfo = ANSWER_VENDOR_INFO[id];
  return withMessageKey(
    {
      id,
      status: info.status,
      credential: info.credential,
      labelKey: info.labelKey,
      models: info.models === "catalog" ? ("catalog" as const) : info.models.map(modelNode),
    },
    info.messageKey,
  );
}

function tierNode(id: AnswerTier, overrides: TierStatusOverride): TierNode {
  const info: TierInfo = ANSWER_TIER_INFO[id];
  const override = overrides[id];
  const vendors = info.vendors
    .map(vendorNode)
    .filter((vendor) => vendor.status !== NODE_STATUSES.disabled);
  return withMessageKey(
    {
      id,
      status: override ?? info.status,
      labelKey: info.labelKey,
      order: info.order,
      vendors,
      decidedBy: override === undefined ? info.decidedBy : ("dev-override" as const),
    },
    info.messageKey,
  );
}

/**
 * True when the tier is available, the vendor is listed and available under it, and the
 * model is available (any non-empty id passes for a `"catalog"` vendor).
 */
export function isSelectionAllowed(
  tree: Pick<AnsweringTree, "tiers">,
  selection: AnswerSelection,
): boolean {
  const tier = tree.tiers.find((node) => node.id === selection.tier);
  if (tier === undefined || !isSelectable(tier.status)) return false;
  const vendor = tier.vendors.find((node) => node.id === selection.vendor);
  if (vendor === undefined || !isSelectable(vendor.status)) return false;
  if (vendor.models === "catalog") return selection.modelId.length > 0;
  const model = vendor.models.find((node) => node.id === selection.modelId);
  return model !== undefined && isSelectable(model.status);
}

/** A selection that is not allowed (coming-soon, disabled, unknown) falls back to the LOCAL default. */
export function resolveEffectiveSelection(
  preferences: AnswerPreferences,
  tree: Pick<AnsweringTree, "tiers">,
  defaultLocalModelId: string,
): AnswerSelection {
  const { tier, vendor, modelId } = preferences;
  if (isSelectionAllowed(tree, { tier, vendor, modelId })) return { tier, vendor, modelId };
  const fallback = defaultAnswerPreferences(preferences.localModelId || defaultLocalModelId);
  return { tier: fallback.tier, vendor: fallback.vendor, modelId: fallback.modelId };
}

/**
 * Derives the tree every surface and validator reads. Pure and deterministic.
 *
 * The LOCAL fallback for a choice that is not allowed uses `preferences.localModelId`;
 * `options.defaultLocalModelId` applies only when that is empty. When both are absent it
 * falls back to the preferences' own model id if they are LOCAL, and to `""` otherwise.
 */
export function allowedChoices(
  preferences: AnswerPreferences,
  _entitlement: Entitlement,
  overrides: TierStatusOverride = {},
  options?: { defaultLocalModelId?: string },
): AnsweringTree {
  const tiers = Object.values(ANSWER_TIERS)
    .map((id) => tierNode(id, overrides))
    .sort((a, b) => a.order - b.order);
  const selected: AnswerSelection = {
    tier: preferences.tier,
    vendor: preferences.vendor,
    modelId: preferences.modelId,
  };
  const defaultLocalModelId =
    options?.defaultLocalModelId ??
    (preferences.tier === ANSWER_TIERS.local ? preferences.modelId : "");
  return {
    tiers,
    selected,
    effective: resolveEffectiveSelection(preferences, { tiers }, defaultLocalModelId),
  };
}

/**
 * Effort for one request: undefined when the model has no effort option; else the stored
 * override if the model lists it, else the kind's default if listed, else the first choice.
 * `recap`, `digest` and `keyTest` have no override slot, so only the default applies.
 */
export function effortFor(
  preferences: AnswerPreferences,
  kind: RequestKind,
  model: Pick<ModelNode, "options"> | null,
): EffortLevel | undefined {
  const descriptor = model?.options.find((option) => option.id === "effort");
  if (descriptor === undefined || descriptor.choices.length === 0) return undefined;
  const override =
    kind === "shortAnswer" || kind === "explanation"
      ? preferences.options?.[kind]?.effort
      : undefined;
  if (override !== undefined && descriptor.choices.includes(override)) return override;
  const fallback = DEFAULT_EFFORT_BY_REQUEST_KIND[kind];
  return descriptor.choices.includes(fallback) ? fallback : descriptor.choices[0];
}

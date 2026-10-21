import type { ObjectProperties } from "../types";

/**
 * `available`: drawn, selectable, accepted by main. `coming-soon`: drawn disabled with a
 * message, refused by main. `disabled`: not drawn, refused.
 */
export const NODE_STATUSES = {
  available: "available",
  comingSoon: "coming-soon",
  disabled: "disabled",
} as const;
export type NodeStatus = ObjectProperties<typeof NODE_STATUSES>;

export function isSelectable(status: NodeStatus): boolean {
  return status === NODE_STATUSES.available;
}

export function isNodeStatus(value: unknown): value is NodeStatus {
  return Object.values(NODE_STATUSES).some((status) => status === value);
}

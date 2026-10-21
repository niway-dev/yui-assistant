import type { AnswerVendor, AnsweringTree, VendorNode } from "@shared/types";

/** The node for a vendor wherever it sits in the tree, or `undefined` when it is not there. */
export function vendorNode(tree: AnsweringTree, id: AnswerVendor): VendorNode | undefined {
  for (const tier of tree.tiers) {
    const found = tier.vendors.find((vendor) => vendor.id === id);
    if (found !== undefined) return found;
  }
  return undefined;
}

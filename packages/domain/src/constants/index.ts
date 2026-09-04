/**
 * Domain-wide constants.
 *
 * Empty by design so far — nothing in this workspace needs a cross-cutting
 * domain constant yet. Kept as a real export (not deleted) because
 * `packages/domain`'s `package.json#exports` declares `./constants` as public
 * API; a placeholder with no content trips the linter's empty-file rule, so
 * this re-exports an explicit marker instead of nothing.
 */
export const DOMAIN_CONSTANTS_PLACEHOLDER = true as const;

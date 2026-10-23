/**
 * Every table this package owns is named `yui_<name>`, after the `yui-api` app that owns the
 * database (one name per app). It replaced the template's `monorepo_template` prefix on
 * 2026-10-22, before production had any tables.
 */
export const TABLE_PREFIX = "yui";

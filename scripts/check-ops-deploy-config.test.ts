import { describe, expect, test } from "bun:test";
import {
  checkOpsDeployConfig,
  isBareHttpsOrigin,
  MIN_SECRET_LENGTH,
  OPS_BETTER_AUTH_URL,
  PLACEHOLDER_DATABASE_ID,
  stripJsonc,
  validateDeployEnv,
  validateWranglerConfig,
} from "../.github/scripts/check-ops-deploy-config.mjs";

const validWrangler = `{
  // Local comments and trailing commas are allowed in wrangler.jsonc.
  "name": "yui-ops",
  "workers_dev": false,
  "preview_urls": false,
  "assets": {
    "directory": "./dist/client",
    "run_worker_first": true,
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "yui-ops",
      "database_id": "11111111-2222-3333-4444-555555555555",
    },
  ],
  "routes": [{ "pattern": "ops.askyui.app", "custom_domain": true }],
}`;

const validEnv = {
  OPS_BETTER_AUTH_SECRET: "a".repeat(MIN_SECRET_LENGTH),
  OPS_BETTER_AUTH_URL: OPS_BETTER_AUTH_URL,
  OPS_ACCESS_TEAM_DOMAIN: "https://yui.cloudflareaccess.com",
  OPS_ACCESS_AUD: "aud-123",
  OPS_OPERATOR_EMAILS: "owner@example.com",
};

function check(overrides: { wrangler?: string; env?: Record<string, string | undefined> }) {
  return checkOpsDeployConfig({
    wranglerText: overrides.wrangler ?? validWrangler,
    env: { ...validEnv, ...overrides.env },
  });
}

describe("check-ops-deploy-config", () => {
  test("strips JSONC comments and trailing commas without touching string values", () => {
    const parsed = JSON.parse(
      stripJsonc(`{
        // "vars": { "in_comment": "ignored" }
        "url": "https://ops.askyui.app", /* block comment */
        "routes": [{ "pattern": "ops.askyui.app", },],
      }`),
    );
    expect(parsed).toEqual({
      url: "https://ops.askyui.app",
      routes: [{ pattern: "ops.askyui.app" }],
    });
  });

  test("accepts a valid wrangler config and environment, linked or unlinked", () => {
    expect(check({})).toEqual([]);
    expect(
      check({
        env: {
          YUI_CLOUD_URL: "https://yui-cloud.convex.site",
          CLOUD_OPS_API_SECRET: "b".repeat(MIN_SECRET_LENGTH),
        },
      }),
    ).toEqual([]);
  });

  test("rejects malformed JSONC and non-object configs", () => {
    expect(validateWranglerConfig("{ nope")).toEqual([expect.stringContaining("not valid JSONC")]);
    expect(validateWranglerConfig("[]")).toEqual([
      "apps/ops/wrangler.jsonc must contain a JSON object",
    ]);
  });

  test("rejects the placeholder D1 database_id and REPLACE_ME", () => {
    expect(
      check({
        wrangler: validWrangler.replace(
          "11111111-2222-3333-4444-555555555555",
          PLACEHOLDER_DATABASE_ID,
        ),
      }),
    ).toEqual([expect.stringContaining("placeholder D1")]);
    expect(
      check({ wrangler: validWrangler.replace('"name": "yui-ops"', '"name": "REPLACE_ME"') }),
    ).toEqual([expect.stringContaining("REPLACE_ME")]);
  });

  test("rejects any vars block and ACCESS_JWKS_JSON", () => {
    expect(
      check({
        wrangler: validWrangler.replace(
          '"name": "yui-ops",',
          '"name": "yui-ops", "vars": {"A": "1"},',
        ),
      }),
    ).toEqual([expect.stringContaining('"vars"')]);
    expect(
      check({
        wrangler: validWrangler.replace(
          '"name": "yui-ops",',
          '"name": "yui-ops", "env": { "production": { "vars": { "A": "1" } } },',
        ),
      }),
    ).toEqual([expect.stringContaining('"vars"')]);
    expect(
      check({
        wrangler: validWrangler.replace(
          '"name": "yui-ops",',
          '"name": "yui-ops", "ACCESS_JWKS_JSON": "x",',
        ),
      }),
    ).toEqual([expect.stringContaining("ACCESS_JWKS_JSON")]);
  });

  test("requires workers_dev=false, preview_urls=false and assets.run_worker_first=true", () => {
    expect(
      check({ wrangler: validWrangler.replace('"workers_dev": false', '"workers_dev": true') }),
    ).toEqual([expect.stringContaining("workers_dev")]);
    expect(check({ wrangler: validWrangler.replace('  "workers_dev": false,\n', "") })).toEqual([
      expect.stringContaining("workers_dev"),
    ]);
    expect(
      check({ wrangler: validWrangler.replace('"preview_urls": false', '"preview_urls": true') }),
    ).toEqual([expect.stringContaining("preview_urls")]);
    expect(check({ wrangler: validWrangler.replace('  "preview_urls": false,\n', "") })).toEqual([
      expect.stringContaining("preview_urls"),
    ]);
    expect(
      check({
        wrangler: validWrangler.replace('"run_worker_first": true', '"run_worker_first": false'),
      }),
    ).toEqual([expect.stringContaining("run_worker_first")]);
  });

  test("requires the ops.askyui.app custom-domain route", () => {
    for (const routes of [
      "",
      '"routes": [{ "pattern": "other.askyui.app", "custom_domain": true }],',
      '"routes": [{ "pattern": "ops.askyui.app", "custom_domain": false }],',
      '"routes": [{ "pattern": "ops.askyui.app/path", "custom_domain": true }],',
    ]) {
      const wrangler = validWrangler.replace(
        '"routes": [{ "pattern": "ops.askyui.app", "custom_domain": true }],',
        routes,
      );
      expect(check({ wrangler })).toEqual([expect.stringContaining("ops.askyui.app")]);
    }
  });

  test("requires exact OPS_BETTER_AUTH_URL https://ops.askyui.app", () => {
    for (const url of [
      "http://localhost:3002",
      "http://127.0.0.1:3002",
      "https://ops.askyui.app/",
      "https://ops.askyui.app/path",
      "https://other.askyui.app",
      "",
    ]) {
      expect(check({ env: { OPS_BETTER_AUTH_URL: url } })).toEqual([
        expect.stringContaining("OPS_BETTER_AUTH_URL"),
      ]);
    }
  });

  test("requires OPS_BETTER_AUTH_SECRET to be at least 32 characters", () => {
    expect(check({ env: { OPS_BETTER_AUTH_SECRET: undefined } })).toEqual([
      expect.stringContaining("OPS_BETTER_AUTH_SECRET"),
    ]);
    expect(check({ env: { OPS_BETTER_AUTH_SECRET: "a".repeat(MIN_SECRET_LENGTH - 1) } })).toEqual([
      expect.stringContaining("OPS_BETTER_AUTH_SECRET"),
    ]);
    expect(
      check({ env: { OPS_BETTER_AUTH_SECRET: "REPLACE_ME".padEnd(MIN_SECRET_LENGTH, "x") } }),
    ).toEqual([expect.stringContaining("OPS_BETTER_AUTH_SECRET")]);
  });

  test("requires OPS_ACCESS_TEAM_DOMAIN to be a bare https origin", () => {
    expect(isBareHttpsOrigin("https://yui.cloudflareaccess.com")).toBe(true);
    for (const domain of [
      "",
      "http://yui.cloudflareaccess.com",
      "https://yui.cloudflareaccess.com/",
      "https://yui.cloudflareaccess.com/path",
      "https://yui.cloudflareaccess.com?x=1",
      "yui.cloudflareaccess.com",
    ]) {
      expect(check({ env: { OPS_ACCESS_TEAM_DOMAIN: domain } })).toEqual([
        expect.stringContaining("OPS_ACCESS_TEAM_DOMAIN"),
      ]);
    }
  });

  test("requires a non-empty OPS_ACCESS_AUD", () => {
    for (const aud of ["", "   ", "REPLACE_ME"]) {
      expect(check({ env: { OPS_ACCESS_AUD: aud } })).toEqual([
        expect.stringContaining("OPS_ACCESS_AUD"),
      ]);
    }
  });

  test("requires at least one operator email and rejects non-emails", () => {
    for (const emails of ["", "  ", ",,", "not-an-email", "owner@example.com,bad"]) {
      expect(check({ env: { OPS_OPERATOR_EMAILS: emails } })).toEqual([
        expect.stringContaining("OPS_OPERATOR_EMAILS"),
      ]);
    }
    expect(
      check({ env: { OPS_OPERATOR_EMAILS: "owner@example.com, second@example.com" } }),
    ).toEqual([]);
  });

  test("requires YUI_CLOUD_URL and CLOUD_OPS_API_SECRET together", () => {
    const secret = "b".repeat(MIN_SECRET_LENGTH);
    expect(check({ env: { YUI_CLOUD_URL: "https://yui-cloud.convex.site" } })).toEqual([
      expect.stringContaining("set together"),
    ]);
    expect(check({ env: { CLOUD_OPS_API_SECRET: secret } })).toEqual([
      expect.stringContaining("set together"),
    ]);
    expect(check({ env: { YUI_CLOUD_URL: "   ", CLOUD_OPS_API_SECRET: "   " } })).toEqual([
      expect.stringContaining("YUI_CLOUD_URL"),
      expect.stringContaining("CLOUD_OPS_API_SECRET"),
    ]);
  });

  test("validates the paired cloud link values", () => {
    const secret = "b".repeat(MIN_SECRET_LENGTH);
    for (const url of [
      "http://localhost:3211",
      "https://yui-cloud.convex.site/",
      "https://yui-cloud.convex.site/path",
      "yui-cloud.convex.site",
    ]) {
      expect(check({ env: { YUI_CLOUD_URL: url, CLOUD_OPS_API_SECRET: secret } })).toEqual([
        expect.stringContaining("YUI_CLOUD_URL"),
      ]);
    }
    expect(
      check({
        env: {
          YUI_CLOUD_URL: "https://yui-cloud.convex.site",
          CLOUD_OPS_API_SECRET: "b".repeat(MIN_SECRET_LENGTH - 1),
        },
      }),
    ).toEqual([expect.stringContaining("CLOUD_OPS_API_SECRET")]);
    expect(
      check({
        env: {
          YUI_CLOUD_URL: "https://yui-cloud.convex.site",
          CLOUD_OPS_API_SECRET: validEnv.OPS_BETTER_AUTH_SECRET,
        },
      }),
    ).toEqual([expect.stringContaining("must differ")]);
  });

  test("validateDeployEnv with no environment reports every missing requirement", () => {
    const errors = validateDeployEnv({});
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("OPS_BETTER_AUTH_SECRET"),
        expect.stringContaining("OPS_BETTER_AUTH_URL"),
        expect.stringContaining("OPS_ACCESS_TEAM_DOMAIN"),
        expect.stringContaining("OPS_ACCESS_AUD"),
        expect.stringContaining("OPS_OPERATOR_EMAILS"),
      ]),
    );
    expect(errors).toHaveLength(5);
  });
});

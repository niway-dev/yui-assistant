// Pre-deploy guard for the `ops` release unit (apps/ops, Worker `yui-ops`).
//
// Runs in deploy-ops.yml before anything is built or deployed. It parses
// apps/ops/wrangler.jsonc (JSONC) and the GitHub `production` environment values,
// and refuses to continue when the Worker config or the secrets are unsafe.
// It never prints secret values.
//
//   node .github/scripts/check-ops-deploy-config.mjs [path/to/wrangler.jsonc]
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OPS_BETTER_AUTH_URL = "https://ops.askyui.app";
export const PLACEHOLDER_DATABASE_ID = "00000000-0000-0000-0000-000000000000";
export const MIN_SECRET_LENGTH = 32;
const EMAIL_PATTERN = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/** Strips JSONC comments and trailing commas, keeping strings (URLs included) intact. */
export function stripJsonc(text) {
  const source = text.replace(/^\uFEFF/, "");
  let withoutComments = "";
  let inString = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      withoutComments += ch;
      if (ch === "\\") {
        if (i + 1 < source.length) withoutComments += source[++i];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      withoutComments += ch;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i += 1;
      while (i + 1 < source.length && source[i + 1] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    withoutComments += ch;
  }
  return withoutTrailingCommas(withoutComments);
}

function withoutTrailingCommas(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") {
        if (i + 1 < text.length) out += text[++i];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j += 1;
      if (text[j] === "}" || text[j] === "]") continue;
    }
    out += ch;
  }
  return out;
}

export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text));
}

/** A bare https origin: no path, query, fragment, user, port spelling or trailing slash. */
export function isBareHttpsOrigin(value) {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.origin === value &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function hasKey(value, target) {
  if (Array.isArray(value)) return value.some((item) => hasKey(item, target));
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === target) return true;
      if (hasKey(child, target)) return true;
    }
  }
  return false;
}

/** Validates apps/ops/wrangler.jsonc itself. Returns problem messages (empty when valid). */
export function validateWranglerConfig(wranglerText) {
  let stripped;
  let config;
  try {
    stripped = stripJsonc(wranglerText);
    config = JSON.parse(stripped);
  } catch (error) {
    return [
      `apps/ops/wrangler.jsonc is not valid JSONC: ${error instanceof Error ? error.message : "parse error"}`,
    ];
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return ["apps/ops/wrangler.jsonc must contain a JSON object"];
  }

  const errors = [];
  if (stripped.includes(PLACEHOLDER_DATABASE_ID)) {
    errors.push(
      `apps/ops/wrangler.jsonc still has the placeholder D1 database_id ${PLACEHOLDER_DATABASE_ID}; run \`bunx wrangler d1 create yui-ops\` and replace it`,
    );
  }
  if (stripped.includes("REPLACE_ME")) {
    errors.push("apps/ops/wrangler.jsonc still contains REPLACE_ME");
  }
  if (hasKey(config, "vars")) {
    errors.push('apps/ops/wrangler.jsonc must not define a "vars" block');
  }
  if (hasKey(config, "ACCESS_JWKS_JSON") || stripped.includes("ACCESS_JWKS_JSON")) {
    errors.push("apps/ops/wrangler.jsonc must not contain ACCESS_JWKS_JSON");
  }
  if (config.workers_dev !== false) {
    errors.push("apps/ops/wrangler.jsonc must set workers_dev to false");
  }
  if (config.preview_urls !== false) {
    errors.push("apps/ops/wrangler.jsonc must set preview_urls to false");
  }
  if (config.assets?.run_worker_first !== true) {
    errors.push("apps/ops/wrangler.jsonc must set assets.run_worker_first to true");
  }
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const hasOpsRoute = routes.some(
    (route) =>
      route &&
      typeof route === "object" &&
      route.pattern === "ops.askyui.app" &&
      route.custom_domain === true,
  );
  if (!hasOpsRoute) {
    errors.push(
      'apps/ops/wrangler.jsonc routes must contain { "pattern": "ops.askyui.app", "custom_domain": true }',
    );
  }
  return errors;
}

/** Validates the GitHub `production` environment values. Returns problem messages. */
export function validateDeployEnv(env = {}) {
  const errors = [];
  const read = (name) => (typeof env[name] === "string" ? env[name] : "");

  const opsSecret = read("OPS_BETTER_AUTH_SECRET").trim();
  if (opsSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`OPS_BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  } else if (opsSecret.includes("REPLACE_ME")) {
    errors.push("OPS_BETTER_AUTH_SECRET must not be a placeholder");
  }

  if (read("OPS_BETTER_AUTH_URL") !== OPS_BETTER_AUTH_URL) {
    errors.push(
      `OPS_BETTER_AUTH_URL must be exactly ${OPS_BETTER_AUTH_URL} (a loopback URL would enable ACCESS_JWKS_JSON)`,
    );
  }

  const teamDomain = read("OPS_ACCESS_TEAM_DOMAIN");
  if (!isBareHttpsOrigin(teamDomain) || teamDomain.includes("REPLACE_ME")) {
    errors.push(
      "OPS_ACCESS_TEAM_DOMAIN must be a bare https:// origin (no path, query or trailing slash)",
    );
  }

  const aud = read("OPS_ACCESS_AUD").trim();
  if (!aud || aud.includes("REPLACE_ME")) {
    errors.push("OPS_ACCESS_AUD must be a non-empty audience tag");
  }

  const operators = read("OPS_OPERATOR_EMAILS")
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
  if (operators.length === 0) {
    errors.push("OPS_OPERATOR_EMAILS must list at least one operator email");
  } else if (
    operators.some((email) => !EMAIL_PATTERN.test(email) || email.includes("REPLACE_ME"))
  ) {
    errors.push("OPS_OPERATOR_EMAILS must be comma-separated email addresses");
  }

  const cloudUrlRaw = read("YUI_CLOUD_URL");
  const cloudSecretRaw = read("CLOUD_OPS_API_SECRET");
  const cloudUrl = cloudUrlRaw.trim();
  const cloudSecret = cloudSecretRaw.trim();
  const urlSet = cloudUrlRaw !== "";
  const secretSet = cloudSecretRaw !== "";
  if (urlSet !== secretSet) {
    errors.push(
      "YUI_CLOUD_URL and CLOUD_OPS_API_SECRET must be set together (both set or both empty)",
    );
  } else if (urlSet) {
    if (!isBareHttpsOrigin(cloudUrlRaw) || cloudUrl.includes("REPLACE_ME")) {
      errors.push(
        "YUI_CLOUD_URL must be a bare https:// origin when the Yui Cloud link is configured",
      );
    }
    if (cloudSecret.length < MIN_SECRET_LENGTH) {
      errors.push(`CLOUD_OPS_API_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
    } else if (cloudSecret.includes("REPLACE_ME")) {
      errors.push("CLOUD_OPS_API_SECRET must not be a placeholder");
    } else if (cloudSecret === opsSecret) {
      errors.push("CLOUD_OPS_API_SECRET must differ from OPS_BETTER_AUTH_SECRET");
    }
  }
  return errors;
}

/** Runs both guards and returns every problem found. */
export function checkOpsDeployConfig({ wranglerText, env }) {
  return [...validateWranglerConfig(wranglerText), ...validateDeployEnv(env)];
}

function main() {
  const wranglerPath =
    process.argv[2] ??
    resolve(dirname(fileURLToPath(import.meta.url)), "../../apps/ops/wrangler.jsonc");
  let wranglerText;
  try {
    wranglerText = readFileSync(wranglerPath, "utf8");
  } catch (error) {
    console.error(
      `::error::Cannot read ${wranglerPath}: ${error instanceof Error ? error.message : "read error"}`,
    );
    process.exit(1);
  }
  const errors = checkOpsDeployConfig({ wranglerText, env: process.env });
  if (errors.length > 0) {
    for (const error of errors) console.error(`::error::${error}`);
    console.error(`Ops deploy guard failed with ${errors.length} problem(s).`);
    process.exit(1);
  }
  console.log("Ops deploy configuration and secrets are valid.");
}

const isMain =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();

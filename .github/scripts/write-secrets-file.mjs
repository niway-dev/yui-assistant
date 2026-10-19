// Writes a Worker secrets file for `wrangler deploy --secrets-file`, from environment
// variables, without ever printing a value.
//
//   node write-secrets-file.mjs <out.json> --required A,B [--optional C,D]
//
// A required name that is unset or empty fails the deploy before anything ships.
// An optional name that is empty is left out, so it never overwrites a value already
// set on the Worker (wrangler's secrets are additive).
import { writeFileSync } from "node:fs";

function parseArgs(argv) {
  const [out, ...rest] = argv;
  const lists = { "--required": [], "--optional": [] };
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    if (!(flag in lists) || rest[i + 1] === undefined) {
      throw new Error(`usage: write-secrets-file.mjs <out.json> --required A,B [--optional C,D]`);
    }
    lists[flag] = rest[i + 1].split(",").filter(Boolean);
  }
  if (!out) throw new Error("missing output path");
  return { out, required: lists["--required"], optional: lists["--optional"] };
}

const { out, required, optional } = parseArgs(process.argv.slice(2));
const secrets = {};
const missing = [];
for (const name of required) {
  const value = process.env[name];
  if (value) secrets[name] = value;
  else missing.push(name);
}
const skipped = [];
for (const name of optional) {
  const value = process.env[name];
  if (value) secrets[name] = value;
  else skipped.push(name);
}

if (missing.length > 0) {
  console.error(`::error::Missing required configuration: ${missing.join(", ")}`);
  process.exit(1);
}
writeFileSync(out, JSON.stringify(secrets), { mode: 0o600 });
console.log(`Wrote ${Object.keys(secrets).length} value(s): ${Object.keys(secrets).join(", ")}`);
if (skipped.length > 0) console.log(`Not set, left unchanged on the Worker: ${skipped.join(", ")}`);

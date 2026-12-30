// Writes a dotenv file for `convex env set --from-file` from environment variables,
// without ever printing a value.
//
//   node write-convex-env.mjs <out.env> --required A,B [--optional C,D]
//
// A required name that is unset or empty fails the deploy before anything ships.
// An optional name that is empty is left out, so it never overwrites a value
// already set on the Convex deployment.
import { writeFileSync } from "node:fs";

function parseArgs(argv) {
  const [out, ...rest] = argv;
  const lists = { "--required": [], "--optional": [] };
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    if (!(flag in lists) || rest[i + 1] === undefined) {
      throw new Error(`usage: write-convex-env.mjs <out.env> --required A,B [--optional C,D]`);
    }
    lists[flag] = rest[i + 1].split(",").filter(Boolean);
  }
  if (!out) throw new Error("missing output path");
  return { out, required: lists["--required"], optional: lists["--optional"] };
}

const { out, required, optional } = parseArgs(process.argv.slice(2));
const lines = [];
const missing = [];
for (const name of required) {
  const value = process.env[name];
  if (value) lines.push(`${name}=${JSON.stringify(value)}`);
  else missing.push(name);
}
const skipped = [];
for (const name of optional) {
  const value = process.env[name];
  if (value) lines.push(`${name}=${JSON.stringify(value)}`);
  else skipped.push(name);
}

if (missing.length > 0) {
  console.error(`::error::Missing required configuration: ${missing.join(", ")}`);
  process.exit(1);
}
writeFileSync(out, `${lines.join("\n")}\n`, { mode: 0o600 });
console.log(
  `Wrote ${lines.length} value(s): ${lines.map((line) => line.slice(0, line.indexOf("="))).join(", ")}`,
);
if (skipped.length > 0)
  console.log(`Not set, left unchanged on the deployment: ${skipped.join(", ")}`);

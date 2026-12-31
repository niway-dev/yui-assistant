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

// dotenv's double-quoted value parser expands only \n and \r; it does not unescape
// \" or \\. Format each value so dotenv reads back exactly the original bytes, and
// refuse values that cannot round-trip instead of writing a silently corrupted secret.
function formatValue(name, value) {
  const hasNewline = value.includes("\n") || value.includes("\r");
  if (hasNewline) {
    if (value.includes("\\") || value.includes('"')) {
      throw new Error(
        `Cannot write ${name}: a value with line breaks cannot contain backslashes or double quotes and still round-trip through dotenv`,
      );
    }
    const escaped = value.replace(/\r/g, "\\r").replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes("\\")) return `"${value}"`;
  throw new Error(
    `Cannot write ${name}: a value with single quotes cannot also contain double quotes or backslashes and still round-trip through dotenv`,
  );
}

const { out, required, optional } = parseArgs(process.argv.slice(2));
const lines = [];
const missing = [];
for (const name of required) {
  const value = process.env[name];
  if (value) lines.push(`${name}=${formatValue(name, value)}`);
  else missing.push(name);
}
const skipped = [];
for (const name of optional) {
  const value = process.env[name];
  if (value) lines.push(`${name}=${formatValue(name, value)}`);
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

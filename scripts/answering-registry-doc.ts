import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  ANSWER_MODEL_INFO,
  ANSWER_TIER_INFO,
  ANSWER_VENDOR_INFO,
  DEFAULT_EFFORT_BY_REQUEST_KIND,
  REQUEST_KINDS,
} from "../packages/domain/src/answering/index.ts";

export const START_MARKER = "<!-- generated:answering-registry -->";
export const END_MARKER = "<!-- /generated -->";
const DEFAULT_FILE = resolve(import.meta.dir, "../docs/reference/answering-registry.md");
const EMPTY = "—";

const INTRO = `# Answering registry

This page lists every answering tier, vendor and model the app knows, with its status and options. The block between the markers is generated from \`packages/domain/src/answering/\` by \`bun run docs:answering\` and checked by \`verify\` ([ADR-0072](../adr/0072-the-answering-registry-doc-is-generated-and-checked.md)), so do not edit it by hand. The reasons behind the tree live in [ADR-0069](../adr/0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) and its amendments.
`;

const code = (value: string | number) => `\`${value}\``;
const list = (items: readonly string[]) => (items.length ? items.map(code).join(", ") : EMPTY);

/** A Markdown table with padded columns, matching what `oxfmt` emits. */
function table(header: string[], rows: string[][]): string {
  const widths = header.map((h, i) => Math.max(h.length, 3, ...rows.map((r) => r[i]!.length)));
  const line = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i]!)).join(" | ")} |`;
  return [
    line(header),
    `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`,
    ...rows.map(line),
  ].join("\n");
}

function sortBy<T>(items: T[], key: (item: T) => string | number): T[] {
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export function renderAnsweringRegistry(): string {
  const tiers = sortBy(Object.entries(ANSWER_TIER_INFO), ([, info]) => info.order);
  const vendors = tiers.flatMap(([tier]) =>
    Object.entries(ANSWER_VENDOR_INFO).filter(([, info]) => info.tier === tier),
  );
  const models = sortBy(Object.entries(ANSWER_MODEL_INFO), ([id, info]) => `${info.vendor}\0${id}`);

  const tierTable = table(
    ["Tier", "Order", "Status", "Decided by", "Vendors"],
    tiers.map(([id, info]) => [
      code(id),
      String(info.order),
      info.status,
      info.decidedBy,
      list(info.vendors),
    ]),
  );
  const vendorTable = table(
    ["Vendor", "Tier", "Status", "Credential", "Models"],
    vendors.map(([id, info]) => [
      code(id),
      code(info.tier),
      info.status,
      info.credential,
      info.models === "catalog" ? "local catalog" : list(info.models),
    ]),
  );
  const modelTable = table(
    ["Model", "Vendor", "Status", "Effort choices", "Credit weight"],
    models.map(([id, info]) => {
      const effort = info.options.find((o) => o.id === "effort");
      return [
        code(id),
        code(info.vendor),
        info.status,
        effort ? list(effort.choices) : EMPTY,
        "creditWeight" in info ? String(info.creditWeight) : EMPTY,
      ];
    }),
  );
  const effortTable = table(
    ["Request kind", "Default effort"],
    Object.values(REQUEST_KINDS).map((kind) => [
      code(kind),
      code(DEFAULT_EFFORT_BY_REQUEST_KIND[kind]),
    ]),
  );

  return [
    "## Tiers",
    tierTable,
    "## Vendors",
    vendorTable,
    "## Models",
    modelTable,
    "## Effort by request kind",
    effortTable,
  ]
    .join("\n\n")
    .concat("\n");
}

export function applyGenerated(existing: string, generated: string): string {
  const start = existing.indexOf(START_MARKER);
  const end = existing.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Missing ${START_MARKER} / ${END_MARKER} markers`);
  }
  return `${existing.slice(0, start + START_MARKER.length)}\n\n${generated}\n${existing.slice(end)}`;
}

export function initialPage(): string {
  return `${INTRO}\n${START_MARKER}\n${END_MARKER}\n`;
}

/** Minimal unified-style line diff (LCS), enough to show a stale block. */
export function lineDiff(a: string, b: string): string {
  const x = a.split("\n");
  const y = b.split("\n");
  const dp = Array.from({ length: x.length + 1 }, () =>
    Array.from({ length: y.length + 1 }, () => 0),
  );
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push(`-${x[i++]}`);
    else out.push(`+${y[j++]}`);
  }
  while (i < x.length) out.push(`-${x[i++]}`);
  while (j < y.length) out.push(`+${y[j++]}`);
  return out.join("\n");
}

function main(argv: string[]): number {
  const check = argv.includes("--check");
  const fileFlag = argv.indexOf("--file");
  const file = fileFlag === -1 ? DEFAULT_FILE : resolve(argv[fileFlag + 1]!);
  const existing = existsSync(file) ? readFileSync(file, "utf8") : initialPage();
  let next: string;
  try {
    next = applyGenerated(existing, renderAnsweringRegistry());
  } catch (error) {
    console.error(`${file}: ${(error as Error).message}`);
    return 2;
  }
  if (check) {
    if (next === existing) return 0;
    console.log(lineDiff(existing, next));
    console.error(`${file} is stale. Run \`bun run docs:answering\` and commit the result.`);
    return 1;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
  return 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));

/**
 * Prints every ADR in `docs/adr/` with its number, title and Status line.
 *
 *   bun run adr:list               # every ADR
 *   bun run adr:list amended       # only ADRs whose title or status matches (case-insensitive)
 *
 * There is no hand-kept ADR index: each ADR's own Status line is the only record of its state,
 * and this list is generated from those lines on demand, never committed. A committed index
 * that every ADR-adding PR edits at the same spot is a merge-conflict magnet.
 * Contract: general-knowledge/conventions/adr-pattern.md ("No hand-kept index").
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface AdrEntry {
  number: string;
  title: string;
  status: string;
}

const FIELD_START = /^(?:- )?\*\*[^*]+:\*\*/;

/** Reads number, title and status from one ADR's Markdown. */
export function parseAdr(fileName: string, text: string): AdrEntry {
  const lines = text.split("\n");
  const number = fileName.slice(0, 4);
  const heading = lines.find((line) => line.startsWith("# ")) ?? "";
  const title = heading.replace(/^# ADR[- ]?\d+\s*[—:-]\s*/, "").trim() || fileName;

  const start = lines.findIndex((line) => /^(?:- )?\*\*Status:\*\*/.test(line));
  if (start === -1) return { number, title, status: "(no Status line)" };

  const parts = [lines[start].replace(/^(?:- )?\*\*Status:\*\*\s*/, "")];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "" || FIELD_START.test(line) || line.startsWith("#")) break;
    parts.push(line.trim());
  }
  return { number, title, status: parts.join(" ").trim() };
}

export function filterAdrs(entries: AdrEntry[], query: string | undefined): AdrEntry[] {
  if (!query) return entries;
  const needle = query.toLowerCase();
  return entries.filter((entry) => `${entry.title} ${entry.status}`.toLowerCase().includes(needle));
}

export function listAdrs(dir: string): AdrEntry[] {
  return readdirSync(dir)
    .filter((name) => /^\d{4}-.*\.md$/.test(name))
    .sort()
    .map((name) => parseAdr(name, readFileSync(join(dir, name), "utf8")));
}

if (import.meta.main) {
  const dir = resolve(import.meta.dir, "..", "docs", "adr");
  for (const entry of filterAdrs(listAdrs(dir), process.argv[2])) {
    console.log(`${entry.number}  ${entry.title}\n      ${entry.status}`);
  }
}

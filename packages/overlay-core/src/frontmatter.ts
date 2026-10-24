/**
 * A hand-written frontmatter parser/serializer for profile markdown files.
 *
 * `09-reimplementation-reference.md` §5 requires frontmatter to be "parsed
 * without taking on a YAML dependency" — this module recognises exactly
 * three *managed* keys (`name`, `confidential`, `model`) and preserves any
 * other hand-written `key: value` line verbatim, rather than pulling in
 * `gray-matter`/`js-yaml`/similar. A fourth managed key, `icon`, was added
 * on 2026-10-21 (the glyph Home draws on the profile's card); it is a free
 * string on disk, like `model` — the renderer decides which values it can draw.
 *
 * Grammar (deliberately small — see the Phase 6 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-frontmatter-parsers-exact-grammar-and-limits) for
 * the full reasoning):
 *
 * - A frontmatter block is present only when the file's very first line is
 *   exactly `---`. The next line that is exactly `---` closes it. No closing
 *   delimiter found -> the whole file is treated as body with no
 *   frontmatter at all (defensive: a plain-text profile.md never throws).
 * - Every line strictly between the two delimiters is either:
 *     - a managed line: `name: <value>`, `model: <value>`, `icon: <value>`,
 *       or `confidential: <value>` where `<value>` case-insensitively parses
 *       as `true`/`false`. `name`/`model`/`icon` accept any (possibly empty)
 *       string.
 *     - anything else — a differently-cased key, an unrecognised key, a
 *       `confidential:` line whose value is not `true`/`false`, a comment, a
 *       blank line — preserved as an *unknown line*, byte-for-byte, in
 *       `ParsedFrontmatter.unknownLines`.
 * - `\r\n` line endings are tolerated on read (a trailing `\r` is stripped
 *   before matching); every write always uses `\n` — matching every other
 *   writer in this codebase (`event-log.ts`, `SettingsStore`).
 * - On serialize, managed keys are written first, in the fixed order
 *   `name`, `confidential`, `model`, `icon` (only the keys actually present in the
 *   `managed` record given to {@link serializeFrontmatter}), followed by
 *   `unknownLines` in their original relative order. This canonicalises
 *   layout rather than preserving the exact interleaved position a person
 *   may have hand-written a key in — a deliberate simplification: nothing in
 *   this phase's exit criteria depends on byte-identical line order, only on
 *   every value (managed or not) surviving a read-then-write.
 */

const DELIMITER = "---";

/** A profile's say on saving call audio; mirrors `ProfileAudioSaving` in the desktop contract (this package cannot import from the app). */
export type FrontmatterAudioSaving = "default" | "always" | "never";

function parseAudioSaving(value: string): FrontmatterAudioSaving | null {
  const normalized = value.trim().toLowerCase();
  return normalized === "default" || normalized === "always" || normalized === "never"
    ? normalized
    : null;
}

export interface ManagedFrontmatter {
  /** `undefined` means the key was not present at all — distinct from an explicit empty string. */
  name?: string;
  confidential?: boolean;
  model?: string;
  /** The profile's icon name, as the renderer's catalog spells it (`folder`, `users`, …). */
  icon?: string;
  /** `audioSaving: always|never`; absent (or `default`) follows the global switch. */
  audioSaving?: FrontmatterAudioSaving;
}

export interface ParsedFrontmatter {
  managed: ManagedFrontmatter;
  /** Every non-managed line found inside the frontmatter block, verbatim, in original order. */
  unknownLines: string[];
}

export interface ParsedMarkdownDocument {
  frontmatter: ParsedFrontmatter;
  /** Everything after the closing delimiter's line, exactly as written. */
  body: string;
  /** Whether a frontmatter block was found at all. */
  hadFrontmatterBlock: boolean;
}

function stripCr(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/** Matches `key: value` (value may be empty). Keys are letters/digits/-/_ only, matching the three managed keys' own shape. */
const KEY_VALUE_PATTERN = /^([A-Za-z0-9_-]+):[ \t]?(.*)$/;

function parseBoolean(value: string): boolean | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return null;
}

export function parseFrontmatter(raw: string): ParsedMarkdownDocument {
  const normalizedRaw = raw;
  const lines = normalizedRaw.split("\n");
  const firstLine = lines.length > 0 ? stripCr(lines[0]!) : undefined;

  if (firstLine !== DELIMITER) {
    return {
      frontmatter: { managed: {}, unknownLines: [] },
      body: normalizedRaw,
      hadFrontmatterBlock: false,
    };
  }

  let closingIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (stripCr(lines[i]!) === DELIMITER) {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    // No closing fence: not a real frontmatter block, treat as plain body.
    return {
      frontmatter: { managed: {}, unknownLines: [] },
      body: normalizedRaw,
      hadFrontmatterBlock: false,
    };
  }

  const managed: ManagedFrontmatter = {};
  const unknownLines: string[] = [];

  for (let i = 1; i < closingIndex; i += 1) {
    const original = lines[i]!;
    const line = stripCr(original);
    const match = KEY_VALUE_PATTERN.exec(line);
    if (!match) {
      unknownLines.push(original);
      continue;
    }
    const key = match[1]!;
    const value = match[2]!;

    if (key === "name") {
      managed.name = value;
    } else if (key === "model") {
      managed.model = value;
    } else if (key === "icon") {
      managed.icon = value;
    } else if (key === "audioSaving") {
      const parsed = parseAudioSaving(value);
      if (parsed === null) {
        unknownLines.push(original);
      } else {
        managed.audioSaving = parsed;
      }
    } else if (key === "confidential") {
      const parsed = parseBoolean(value);
      if (parsed === null) {
        unknownLines.push(original);
      } else {
        managed.confidential = parsed;
      }
    } else {
      unknownLines.push(original);
    }
  }

  // Body is everything after the closing delimiter's own line terminator.
  const bodyLines = lines.slice(closingIndex + 1);
  const body = bodyLines.join("\n");

  return {
    frontmatter: { managed, unknownLines },
    body,
    hadFrontmatterBlock: true,
  };
}

export interface SerializeFrontmatterInput {
  managed: ManagedFrontmatter;
  unknownLines?: readonly string[];
  body: string;
}

/** Always emits a frontmatter block, even if `managed` is empty and `unknownLines` is empty — a profile document always carries one. */
export function serializeFrontmatter(input: SerializeFrontmatterInput): string {
  const lines: string[] = [DELIMITER];

  if (input.managed.name !== undefined) lines.push(`name: ${input.managed.name}`);
  if (input.managed.confidential !== undefined) {
    lines.push(`confidential: ${input.managed.confidential ? "true" : "false"}`);
  }
  if (input.managed.model !== undefined) lines.push(`model: ${input.managed.model}`);
  if (input.managed.icon !== undefined) lines.push(`icon: ${input.managed.icon}`);
  if (input.managed.audioSaving !== undefined) {
    lines.push(`audioSaving: ${input.managed.audioSaving}`);
  }

  for (const line of input.unknownLines ?? []) lines.push(line);

  lines.push(DELIMITER);

  return `${lines.join("\n")}\n${input.body}`;
}

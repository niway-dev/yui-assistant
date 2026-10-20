# .claude/commands/save-feature.md

---

description: Create or update the one flat feature doc for a feature, with its paths, ADR links and gotchas.
allowed-tools: Read, Edit, Write, Glob, Grep, Bash(git log:_), Bash(git diff:_), Bash(git branch:_), Bash(ls:_), Bash(find:_), Bash(date:_)
argument-hint: [feature-name]

---

# Save Feature Documentation

## Step 1: Read configuration

Read the **Configuration** section from `.claude/skills/feature-docs/SKILL.md` to get:

- `DOCS_BASE` — root path for all documentation files
- `DOCS_EXT` — file extension (`.mdx` or `.md`)
- `INDEX_FILE` — name of index files (`index.mdx` or `README.md`)
- `USES_FRONTMATTER` — whether files need YAML frontmatter

Use these values for ALL paths in the steps below. Resolved paths:

- Feature doc: `{DOCS_BASE}/features/{feature-name}{DOCS_EXT}` (one flat file per feature)
- Feature index: `{DOCS_BASE}/features/{INDEX_FILE}` (generated — never edit it to add a feature)
- Changelog entry: `{DOCS_BASE}/changelog/{YYYY-MM-DD}-{short-kebab-title}{DOCS_EXT}` (the index is auto-generated — never edit it)

## Step 2: Identify the feature

Run `ls {DOCS_BASE}/features/` and match the work to an existing doc by what a
person can do with it, not by layer: a change to the API, the web and the
desktop of one feature updates ONE doc.

- If $ARGUMENTS names an existing doc, update it.
- If no doc matches, propose a new kebab-case name and confirm with the user:
  "I'll document this as: `{DOCS_BASE}/features/{feature-name}{DOCS_EXT}` — correct?"

## Step 3: Gather context from the session

Reflect on the current session and gather:

1. **What was built** — Which files were created/modified? Run:
   ```bash
   git diff --name-only main...HEAD 2>/dev/null || git diff --name-only --cached
   ```
2. **Key decisions** — What architectural or technical decisions were made and why?
3. **Gotchas discovered** — What unexpected issues came up? What would trip up the next developer?
4. **Dependencies** — Any new packages, services, or APIs introduced?
5. **How to test** — Specific test commands for this feature
6. **Paths touched** — Do they still match the doc's "Where it lives" table?

If the session context is insufficient (e.g., running this in a fresh session),
ask the user to provide a brief summary of:

- What was implemented
- Any decisions or gotchas worth documenting

## Step 4: Read the templates

Read the templates from `.claude/skills/feature-docs/SKILL.md` and follow
their format exactly.

## Step 5: Write the doc

- **New feature:** create the file with the Feature Doc Template.
- **Existing feature:** rewrite the sections that changed. Delete facts that are
  no longer true; never append dated entries (the skill's rule 1).

Set `lastVerified` to today (`date +%Y-%m-%d`). Check every path in "Where it
lives" exists (`ls` each one) and that the doc stays under 100 lines.

Follow the template format strictly. Do not invent sections that aren't in the template.

## Step 6: Add a changelog entry (only for a notable change)

Create a new entry **file** `{DOCS_BASE}/changelog/{YYYY-MM-DD}-{short-kebab-title}{DOCS_EXT}`
using the Changelog Entry Template from the template skill. Link to the feature doc.

**Do NOT edit `changelog/{INDEX_FILE}`** — it is auto-generated from the entry files
(newest first by filename date prefix); creating the entry file is all it takes.

## Step 7: Present summary

Show the user:

- Path to the new/updated feature doc, and its line count
- Changelog entry added (if any)

Ask: "Want me to commit these documentation changes?"

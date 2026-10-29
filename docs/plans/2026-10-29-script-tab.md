# Script tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fifth panel tab, "Script", that reads the current profile's reference notes one at a time in reading type, with a rail row that opens it.

**Architecture:** No new data, store or IPC. The panel window already reads the profile snapshot (`profiles.get`) through `useProfileSummary`; that hook also returns the notes, the new `ScriptTab` renders one of them with the existing `AnswerMarkdown`, and the rail gets a Script row that mirrors the Checklist row (`panel:show-tab` with `"script"`). Everything is in the renderer plus one shared constant.

**Tech Stack:** Electron 44.1.1 renderer (React, CSS modules), `@invisible-assistant/i18n` (use-intl catalogs `en.json` / `es.json`), vitest + Testing Library (`renderWithProviders`, `installFakeApi`), lucide icons.

**Spec:** `docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md` §4 and ADR-0089 (`docs/adr/0089-the-script-tab-reads-the-profile-notes.md`). Tracker: NIW2-552.

## Global Constraints

- No OS-native popup in the renderer (ADR-0073): no `title` attribute, no native `<select>`; the note picker is `ui/select.tsx`'s `Select` / `SelectOption`.
- Every user-facing string is an i18n key present in both `packages/i18n/messages/en.json` and `es.json` (the parity test fails otherwise). Tests read copy through `messages.en.<group>`.
- Tab order left to right: `answers`, `thread`, `checklist`, `script`, `recaps`.
- The composer stays rendered on the Script tab (only `checklist` hides it).
- Reading sizes: S 15 px / line-height 1.6, M 18 px / 1.6 (default), L 22 px / 1.55; measure capped at `68ch`.
- Commit messages are Conventional Commits (`feat(desktop): …`, `test(desktop): …`, `docs(desktop): …`); the hook rejects anything else. Run `bunx oxfmt --write` on touched files before committing (the pre-commit hook does it too).
- Run tests with `cd apps/desktop && bunx vitest run <path>`; i18n parity with `cd packages/i18n && bunx vitest run`.
- Work only in this worktree. Never `git stash`.

## Review Focus

1. A profile whose notes change between two sessions on the same profile: the panel must show the new notes on the next session, not the previous snapshot. Test: `use-profile-summary` re-reads when the slug changes (Task 3).
2. A note whose filename is selected, then the profile is deleted mid-session (`profiles.get` → `null`): the tab must show the "profile missing" state, never crash on `notes[0]`. Test in Task 3.
3. The selected note disappears from the list (a hand edit on disk between sessions); the tab must fall back to the first note. Test in Task 3.
4. A note with an empty body: the pane renders an empty article, the picker still names the file; no empty-state text. Test in Task 3.
5. The rail with no profile summary yet (`summary === undefined`): the Script row shows no count rather than "No notes". Test in Task 5.

---

### Task 1: `script` joins the panel tabs

**Files:**

- Modify: `apps/desktop/src/shared/types/session-window.ts:62` (`PANEL_TABS`)
- Create: `apps/desktop/src/shared/types/session-window.test.ts`
- Modify: `apps/desktop/src/main/ipc/panel.ipc.test.ts:97-106`

**Interfaces:**

- Produces: `PANEL_TABS = ["answers", "thread", "checklist", "script", "recaps"] as const`; `PanelTab` gains `"script"`. Every `Record<PanelTab, …>` in the renderer stops type-checking until Task 4 fills it; that is expected and is why Task 4 follows.

- [ ] **Step 1: Write the failing tests**

```ts
// apps/desktop/src/shared/types/session-window.test.ts
import { describe, expect, it } from "vitest";
import { PANEL_TABS, isPanelTab } from "./session-window";

describe("PANEL_TABS", () => {
  it("lists the tabs left to right, Script after Checklist", () => {
    expect(PANEL_TABS).toEqual(["answers", "thread", "checklist", "script", "recaps"]);
  });
  it("accepts script and rejects unknown names", () => {
    expect(isPanelTab("script")).toBe(true);
    expect(isPanelTab("notes")).toBe(false);
  });
});
```

In `panel.ipc.test.ts`, extend the existing case "hands a valid tab to showTab and rejects anything else" with a call carrying `"script"` and `expect(showTab).toHaveBeenCalledWith("script")`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/shared/types/session-window.test.ts src/main/ipc/panel.ipc.test.ts`
Expected: FAIL (the array has four entries; `isPanelTab("script")` is false).

- [ ] **Step 3: Add `"script"` after `"checklist"` in `PANEL_TABS`** and update the comment above it to name five tabs.

- [ ] **Step 4: Run the two test files again**

Expected: PASS. `bunx tsc --noEmit -p apps/desktop/tsconfig.web.json --composite false` now fails in `panel.tsx` (`TAB_LABEL_KEY`, `TAB_ICON` incomplete); that is Task 4's job, do not patch it here.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/shared/types/session-window.ts apps/desktop/src/shared/types/session-window.test.ts apps/desktop/src/main/ipc/panel.ipc.test.ts
git commit -m "feat(desktop): add the script panel tab to the shared tab list"
```

### Task 2: i18n keys for the Script tab and the rail row

**Files:**

- Modify: `packages/i18n/messages/en.json` (groups `panel`, `widget`; new group `script`)
- Modify: `packages/i18n/messages/es.json` (same keys)

**Interfaces:**

- Produces these `MessageKey`s, used by Tasks 3–5:
  - `panel.script` — en "Script", es "Guion"
  - `script.position` — en "{index} of {total}", es "{index} de {total}"
  - `script.notePicker` — en "Note", es "Nota"
  - `script.loading` — en "Loading notes…", es "Cargando notas…"
  - `script.emptyTitle` — en "No notes in this profile.", es "Este perfil no tiene notas."
  - `script.emptyBody` — en "Add reference material in the profile before the session, and read it here.", es "Añade material de referencia al perfil antes de la sesión y léelo aquí."
  - `script.profileMissing` — en "This profile is no longer on disk.", es "Este perfil ya no está en el disco."
  - `script.sizeLabel` — en "Text size: {size}", es "Tamaño del texto: {size}"
  - `script.sizeSmall` / `script.sizeMedium` / `script.sizeLarge` — en "small" / "medium" / "large", es "pequeño" / "mediano" / "grande"
  - `widget.script` — en "Script", es "Guion"
  - `widget.scriptOpen` — en "Open the script", es "Abrir el guion"
  - `widget.scriptEmpty` — en "No notes", es "Sin notas"

- [ ] **Step 1: Add the keys to `en.json`** (new top-level `script` group placed after `checklist`; `panel.script` after `panel.checklist`; the three `widget.script*` keys after `widget.checklistOpen`).

- [ ] **Step 2: Run the parity test to see it fail**

Run: `cd packages/i18n && bunx vitest run`
Expected: FAIL — "es defines exactly the same keys as en".

- [ ] **Step 3: Add the same keys to `es.json`** with the Spanish values above.

- [ ] **Step 4: Run the parity test again**

Expected: PASS (both cases).

- [ ] **Step 5: Commit**

```bash
git add packages/i18n/messages/en.json packages/i18n/messages/es.json
git commit -m "feat(i18n): copy for the Script tab and the rail's Script row"
```

### Task 3: `ScriptTab` and the notes on the profile summary

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/widget/use-profile-summary.ts` (add `notes`)
- Create: `apps/desktop/src/renderer/src/features/script/script-tab.tsx`
- Create: `apps/desktop/src/renderer/src/features/script/script-tab.module.css`
- Create: `apps/desktop/src/renderer/src/features/script/script-tab.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/widget/use-profile-summary.test.ts` if it exists (else create next to the hook)

**Interfaces:**

- Consumes: `ProfileNoteDto { filename: string; content: string; revision: string }` from `@shared/types`; `AnswerMarkdown` from `@renderer/features/thread/answer-markdown` (`{ text: string; className?: string }`); `Select`, `SelectOption` from `@renderer/ui/select`; `Button` from `@renderer/ui/button`.
- Produces:
  - `ProfileSummary.notes: ProfileNoteDto[]` (the snapshot's `notes`, in order).
  - `export type ScriptSize = "s" | "m" | "l"`.
  - `export interface ScriptTabProps { notes: ProfileNoteDto[] | null | undefined; profileName: string | null }` — `undefined` while the snapshot is loading, `null` when the profile does not resolve.
  - `export function ScriptTab(props: ScriptTabProps): JSX.Element`.
  - Test ids: `script-tab`, `script-loading`, `script-empty`, `script-profile-missing`, `script-picker` (the `Select`'s wrapper), `script-position`, `script-size` (the size button), `script-pane` (the article, with `data-size="s|m|l"` and `data-filename`).

- [ ] **Step 1: Write the failing tests**

```tsx
// script-tab.test.tsx (shape; use renderWithProviders and messages.en.script)
const notes = [
  { filename: "intro.md", content: "# Intro\n\nHello **world**", revision: "r1" },
  { filename: "demo.md", content: "Second note", revision: "r2" },
];

it("lists the notes by filename and shows the first one rendered as markdown", ...)
  // picker shows "intro.md"; script-position reads "1 of 2"; pane has data-filename="intro.md";
  // within(pane).getByRole("heading", { name: "Intro" }) and getByText("world") (strong) exist.
it("switches the pane when another note is picked", ...)
  // pick "demo.md" through the Select (click the combobox, then the option); pane shows "Second note"; position "2 of 2".
it("cycles the text size s → m → l → s from the size button, starting at m", ...)
  // pane data-size "m"; click → "l"; click → "s"; click → "m"; button's accessible name follows script.sizeLabel with the size word.
it("shows the loading state while notes are undefined and never the empty state", ...)
it("shows the empty state for a profile with no notes", ...)
  // script-empty contains emptyTitle and emptyBody; no picker, no pane.
it("shows the profile-missing state for null", ...)
it("falls back to the first note when the selected filename disappears", ...)
  // rerender with notes lacking the selected file → pane data-filename is the new first file.
it("renders an empty pane, not the empty state, for a note with an empty body", ...)
```

For `use-profile-summary`: a test that seeds `installFakeApi({ profiles: [{ name: "Acme", notes: [{ filename: "a.md", content: "A" }] }] })`, renders the hook (via `renderHook` from Testing Library) and expects `summary.notes` to equal the seeded notes (content and filename), and that changing the slug to a second seeded profile swaps them.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/script src/renderer/src/features/widget/use-profile-summary.test.ts`
Expected: FAIL (module not found / `notes` undefined).

- [ ] **Step 3: Implement**

- `use-profile-summary.ts`: add `notes: ProfileNoteDto[]` to `ProfileSummary`, set from `snapshot.notes`. Update its doc comment (one line).
- `script-tab.tsx`: state `selected: string | null` (filename) and `size: ScriptSize` (`"m"`). Derive `current = notes?.find(n => n.filename === selected) ?? notes?.[0] ?? null`. Header row: the `Select` (`aria-label={t("script.notePicker")}`, one `SelectOption` per filename), a `span` with `script.position` (`index` is 1-based), the profile name at the right, and the size `Button` (`variant="ghost"`, `aria-label={t("script.sizeLabel", { size: t(sizeKey) })}`, click advances `m → l → s → m`). Body: `<article data-testid="script-pane" data-size={size} data-filename={current.filename} className={styles.pane}><AnswerMarkdown text={current.content} className={styles.markdown} /></article>`. Keep a `useRef<Map<string, number>>` of `scrollTop` per filename: save on scroll, restore in a `useEffect` keyed by `current.filename`. States before the header: `notes === undefined` → `script-loading`; `notes === null` → `script-profile-missing`; `notes.length === 0` → `script-empty` (title + body).
- `script-tab.module.css`: `.view` flex column filling the body (copy `.view`/`.header` from `checklist-tab.module.css`); `.pane { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 1.25rem 0.25rem 40vh; }`; `.markdown { max-width: 68ch; }`; size rules on `.pane[data-size="s"] .markdown { font-size: 15px; line-height: 1.6 }`, `m` 18px/1.6, `l` 22px/1.55.

- [ ] **Step 4: Run the tests again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/features/script apps/desktop/src/renderer/src/features/widget/use-profile-summary.ts apps/desktop/src/renderer/src/features/widget/use-profile-summary.test.ts
git commit -m "feat(desktop): ScriptTab reads one profile note at a time in reading type"
```

### Task 4: The panel shows the Script tab

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/panel/panel.tsx:36-49` (label and icon maps), `:55-71` (`PanelProps`), `:223-229` (`badgeFor`), `:311-337` (body switch)
- Modify: `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.tsx:53-74`
- Modify: `apps/desktop/src/renderer/src/features/panel/panel.test.tsx` (harness + new cases), `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.test.tsx`

**Interfaces:**

- Consumes: `ScriptTab`, `ScriptTabProps` (Task 3); `panel.script` key (Task 2); `PanelTab` with `script` (Task 1).
- Produces: `PanelProps.notes: ProfileNoteDto[] | null | undefined`. `TAB_LABEL_KEY.script = "panel.script"`, `TAB_ICON.script = ScrollText` (lucide). `badgeFor("script")` returns `String(notes.length)` when notes is an array, else `null`.

- [ ] **Step 1: Write the failing tests**

In `panel.test.tsx`: extend `PanelHarness` with `notes` (default two notes as in Task 3). Cases:

- "shows five tabs with Script between Checklist and Recaps, badged with the note count": `getAllByRole("tab")` names in order; `panel-badge-script` reads "2".
- "renders the Script tab's body and keeps the composer when Script is selected": click the Script tab → `script-tab` present; `panel-footer` contains the composer (query the composer's textbox by `t.composerPlaceholder`) and no `add-reminder`.
  In `panel-surface.test.tsx`: seed the profile with `notes: [{ filename: "intro.md", content: "Hello" }]`; after selecting the Script tab (or `state.emitSelectTab("script")`), expect `script-pane` to have text "Hello" and `panel-badge-script` "1".

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/panel/panel.test.tsx src/renderer/src/features/panel-surface/panel-surface.test.tsx`
Expected: FAIL (type errors on the maps, missing tab).

- [ ] **Step 3: Implement**

- `panel.tsx`: import `ScrollText` from lucide and `ScriptTab`; fill both maps; add `notes` to `PanelProps` with a doc line; `badgeFor`; replace the final `else` of the body switch with an explicit `props.tab === "checklist" ? <ChecklistTab …/> : <ScriptTab notes={props.notes} profileName={props.profileName} />`. The composer's `hidden={props.tab === "checklist"}` stays as is.
- `panel-surface.tsx`: pass `notes={summary === undefined ? undefined : (summary?.notes ?? null)}`.
- Fix any other test that enumerated four tabs (search `panel.test.tsx` and `panel-surface.test.tsx` for "four" / `toHaveLength(4)`).

- [ ] **Step 4: Run the tests and the web type-check**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/panel src/renderer/src/features/panel-surface && bunx tsc --noEmit -p tsconfig.web.json --composite false`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/features/panel apps/desktop/src/renderer/src/features/panel-surface
git commit -m "feat(desktop): Script tab in the panel, badged with the note count"
```

### Task 5: The rail's Script row

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/widget/widget.tsx:66-130` (`WidgetProps`), `:871-879` (slim checklist button; add the slim Script button right after it), `:1025-1040` (expanded checklist row; add the Script row right after its wrapper)
- Modify: `apps/desktop/src/renderer/src/features/widget/widget.module.css` (reuse `.checklistWrap`, `.checklistRow`, `.checklistLabel`, `.checklistCount`, `.slimChecklist`, `.slimCount`; add nothing unless a selector is checklist-specific)
- Modify: `apps/desktop/src/renderer/src/features/widget-surface/widget-surface.tsx:149-153`
- Modify: `apps/desktop/src/renderer/src/features/widget/widget.test.tsx`, `apps/desktop/src/renderer/src/features/widget-surface/widget-surface.test.tsx`

**Interfaces:**

- Consumes: `widget.script`, `widget.scriptOpen`, `widget.scriptEmpty` (Task 2); `summary` already held by `Widget` from `useProfileSummary` (line 756): the count is `summary?.documents`.
- Produces: `WidgetProps.scriptActive: boolean` and `WidgetProps.onShowScript(): void`. Expanded row `data-testid="widget-script"`, `aria-label={t("widget.scriptOpen")}`, `ScrollText` icon, label `widget.script`, count text `String(summary.documents)` or `widget.scriptEmpty` when 0, nothing while `summary` is `undefined`, chevron; `data-active={props.scriptActive || undefined}`. Slim button `aria-label={t("widget.scriptOpen")}`, icon + `summary?.documents ? String(summary.documents) : "—"`.

- [ ] **Step 1: Write the failing tests**

`widget.test.tsx` (extend `widgetProps` defaults with `scriptActive: false`, `onShowScript: vi.fn()`; the fake profile seed already has notes? If not, add `notes: [{ filename: "a.md", content: "A" }, { filename: "b.md", content: "B" }]` to the seed used by `renderWidget`):

- slim: the button named `t.scriptOpen` reads "2"; with a profile without notes it reads "—"; click calls `onShowScript` once; `data-active` when `scriptActive`.
- expanded: `widget-script` reads "Script" and "2"; with no notes reads `t.scriptEmpty`; click calls `onShowScript`.
- Update the slim-stack enumeration test (line 131) to include the Script button between Checklist and Ask.
  `widget-surface.test.tsx`: mirror the two checklist cases at lines 235-261 for `t.scriptOpen` → `state.showTabCalls` contains `"script"`; `emitPanelTab("script")` highlights.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd apps/desktop && bunx vitest run src/renderer/src/features/widget/widget.test.tsx src/renderer/src/features/widget-surface/widget-surface.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** the two props, the slim button and the expanded row as specified; in `widget-surface.tsx` pass `scriptActive={panelVisible && panelTab === "script"}` and `onShowScript={() => void window.api.panel.showTab("script")}`.

- [ ] **Step 4: Run the tests again**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/features/widget apps/desktop/src/renderer/src/features/widget-surface
git commit -m "feat(desktop): Script row on the rail opens the panel's Script tab"
```

### Task 6: Docs and the ADR status

**Files:**

- Modify: `apps/documentation/src/content/docs/desktop/flow/panel.mdx:3` (description: "five tabs"), `:15` (header list: add "Script" (note count) between Checklist and Recaps), new `## Script tab` section between `## Checklist tab` (line 262) and `## Recaps tab` (line 279), `## Data summary` (reads: the profile snapshot through `profiles.get`)
- Modify: `apps/documentation/src/content/docs/desktop/flow/live-session.mdx:113-116` (new item after the Checklist row: **Script row**), `:132` (slim sequence: "→ Script (icon and count, or "—")" after Checklist), `:353` (Data reads: `profiles.get` for the note count)
- Modify: `docs/adr/0089-the-script-tab-reads-the-profile-notes.md:3-4` (Status line)
- Modify: `docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md:3-4` (banner)

- [ ] **Step 1: Write the `## Script tab` section** in `panel.mdx`, in the page's voice: component path `features/script/script-tab.tsx`; header (note picker, "n of m", profile name, size button cycling small/medium/large, default medium); the pane (markdown via the same renderer as answers, manual scroll, scroll position kept per note while the panel lives); states (loading, empty with the exact copy, profile missing); the composer stays; data (`profiles.get`, read once per session; a hand edit on disk shows next session); "Not verified live".

- [ ] **Step 2: Update `live-session.mdx`** for the rail row (expanded and slim) and the Data paragraph.

- [ ] **Step 3: ADR-0089 Status** → `implemented on \`feat/desktop-script-tab\` (2026-10-29); not verified live.`Spec banner → add a line:`**Script tab (PR 1):** implemented on \`feat/desktop-script-tab\`, not verified live. **Solo kind (PR 2):** not started.`

- [ ] **Step 4: Format and commit**

```bash
bunx oxfmt --write apps/documentation/src/content/docs/desktop/flow/panel.mdx apps/documentation/src/content/docs/desktop/flow/live-session.mdx docs/adr/0089-the-script-tab-reads-the-profile-notes.md docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md
git add apps/documentation/src/content/docs/desktop/flow docs/adr/0089-the-script-tab-reads-the-profile-notes.md docs/specs/2026-10-29-solo-sessions-and-script-tab-design.md
git commit -m "docs(desktop): describe the Script tab and the rail's Script row"
```

### Task 7: Whole-branch verification

- [ ] **Step 1: Lint and format**

Run: `bun run lint && bunx oxfmt --check .`
Expected: exit 0 (the lint includes `check-no-native-title.ts`).

- [ ] **Step 2: Desktop verification**

Run: `bun run verify:desktop > /tmp/verify-desktop.log 2>&1; echo "exit: $?"; tail -20 /tmp/verify-desktop.log`
Expected: exit 0; the renderer and main vitest projects pass; both type-checks pass.

- [ ] **Step 3: Confirm no native popup slipped in**

Run: `git grep -n -E "<select|title=" -- apps/desktop/src/renderer/src/features/script`
Expected: no output.

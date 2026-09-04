import { describe, expect, it } from "vitest";
import { deriveChecklistItemId, parseChecklist, serializeChecklist } from "./checklist";

describe("parseChecklist", () => {
  it("parses plain bullet lines", () => {
    const items = parseChecklist("- Ask about budget\n- Confirm timeline\n");
    expect(items.map((item) => item.text)).toEqual(["Ask about budget", "Confirm timeline"]);
  });

  it("accepts a leading * bullet too", () => {
    const items = parseChecklist("* Ask about budget\n");
    expect(items).toHaveLength(1);
    expect(items[0]!.text).toBe("Ask about budget");
  });

  it("strips a GitHub-style checkbox marker and ignores its checked state", () => {
    const unchecked = parseChecklist("- [ ] Ask about budget\n");
    const checked = parseChecklist("- [x] Ask about budget\n");
    expect(unchecked[0]!.text).toBe("Ask about budget");
    expect(checked[0]!.text).toBe("Ask about budget");
    expect(unchecked[0]!.id).toBe(checked[0]!.id); // same text -> same id, checkbox state carries no meaning in v1
  });

  it("ignores blank lines and non-bullet lines", () => {
    const items = parseChecklist(
      "\n# Checklist\n\n- Ask about budget\n\nSome free text.\n- Confirm timeline\n",
    );
    expect(items.map((item) => item.text)).toEqual(["Ask about budget", "Confirm timeline"]);
  });

  it("assigns stable, deterministic ids from content — same text, same id, across independent parses", () => {
    const a = parseChecklist("- Ask about budget\n");
    const b = parseChecklist("- Ask about budget\n");
    expect(a[0]!.id).toBe(b[0]!.id);
  });

  it("gives two items with identical text distinct, deterministic, order-stable ids", () => {
    const items = parseChecklist("- Follow up\n- Follow up\n");
    expect(items[0]!.id).not.toBe(items[1]!.id);
    expect(items[1]!.id).toBe(`${items[0]!.id}-2`);
  });

  it("reordering items does not change any individual item's id", () => {
    const first = parseChecklist("- Ask about budget\n- Confirm timeline\n");
    const reordered = parseChecklist("- Confirm timeline\n- Ask about budget\n");
    const idByText = (items: ReturnType<typeof parseChecklist>, text: string) =>
      items.find((item) => item.text === text)!.id;
    expect(idByText(first, "Ask about budget")).toBe(idByText(reordered, "Ask about budget"));
    expect(idByText(first, "Confirm timeline")).toBe(idByText(reordered, "Confirm timeline"));
  });

  it("normalises whitespace/case before deriving an id, so trivial re-typing does not silently mint a new id", () => {
    const a = parseChecklist("- Ask about budget\n");
    const b = parseChecklist("-   ASK about   budget  \n");
    expect(a[0]!.id).toBe(b[0]!.id);
  });
});

describe("serializeChecklist", () => {
  it("writes one plain bullet per item, no checkbox markers", () => {
    const out = serializeChecklist([
      { id: "a", text: "Ask about budget" },
      { id: "b", text: "Confirm timeline" },
    ]);
    expect(out).toBe("- Ask about budget\n- Confirm timeline\n");
  });

  it("writes an empty string for an empty list", () => {
    expect(serializeChecklist([])).toBe("");
  });
});

describe("deriveChecklistItemId", () => {
  it("is a 10-character lowercase hex string with no collision set", () => {
    const id = deriveChecklistItemId("Ask about budget");
    expect(id).toMatch(/^[0-9a-f]{10}$/);
  });

  it("appends -2, -3, ... in the order collisions are supplied", () => {
    const existing = new Set<string>();
    const first = deriveChecklistItemId("Follow up", existing);
    existing.add(first);
    const second = deriveChecklistItemId("Follow up", existing);
    existing.add(second);
    const third = deriveChecklistItemId("Follow up", existing);
    expect([first, second, third]).toEqual([first, `${first}-2`, `${first}-3`]);
  });
});

describe("parseChecklist + serializeChecklist round-trip", () => {
  it("re-parsing a serialized checklist yields the same ids and text", () => {
    const original = parseChecklist(
      "- Ask about budget\n- Confirm timeline\n- Follow up\n- Follow up\n",
    );
    const reparsed = parseChecklist(serializeChecklist(original));
    expect(reparsed).toEqual(original);
  });
});

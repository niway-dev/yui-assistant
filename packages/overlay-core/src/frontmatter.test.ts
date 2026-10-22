import { describe, expect, it } from "vitest";
import { parseFrontmatter, serializeFrontmatter } from "./frontmatter";

describe("parseFrontmatter", () => {
  it("parses all four managed keys", () => {
    const raw = [
      "---",
      "name: Interview",
      "confidential: true",
      "model: gpt-5",
      "icon: briefcase",
      "---",
      "Body text here.",
    ].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.hadFrontmatterBlock).toBe(true);
    expect(parsed.frontmatter.managed).toEqual({
      name: "Interview",
      confidential: true,
      model: "gpt-5",
      icon: "briefcase",
    });
    expect(parsed.frontmatter.unknownLines).toEqual([]);
    expect(parsed.body).toBe("Body text here.");
  });

  it("parses confidential case-insensitively", () => {
    const raw = ["---", "confidential: FALSE", "---", ""].join("\n");
    expect(parseFrontmatter(raw).frontmatter.managed.confidential).toBe(false);
  });

  it("preserves an unrecognised key verbatim", () => {
    const raw = ["---", "name: Meeting", "tags: work, urgent", "---", "Body"].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.frontmatter.managed).toEqual({ name: "Meeting" });
    expect(parsed.frontmatter.unknownLines).toEqual(["tags: work, urgent"]);
  });

  it("preserves a confidential line with a non-boolean value as unknown, rather than dropping it", () => {
    const raw = ["---", "confidential: yes", "---", ""].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.frontmatter.managed.confidential).toBeUndefined();
    expect(parsed.frontmatter.unknownLines).toEqual(["confidential: yes"]);
  });

  it("preserves blank lines and comment-shaped lines inside the block verbatim", () => {
    const raw = ["---", "name: Interview", "", "# a hand-written comment", "---", "Body"].join(
      "\n",
    );
    const parsed = parseFrontmatter(raw);
    expect(parsed.frontmatter.unknownLines).toEqual(["", "# a hand-written comment"]);
  });

  it("treats a file with no opening delimiter as plain body, never throws", () => {
    const raw = "Just plain text.\nNo frontmatter at all.";
    const parsed = parseFrontmatter(raw);
    expect(parsed.hadFrontmatterBlock).toBe(false);
    expect(parsed.frontmatter.managed).toEqual({});
    expect(parsed.body).toBe(raw);
  });

  it("treats a file with an opening but no closing delimiter as plain body, never throws", () => {
    const raw = ["---", "name: Interview", "no closing fence here"].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.hadFrontmatterBlock).toBe(false);
    expect(parsed.body).toBe(raw);
  });

  it("tolerates CRLF line endings on read", () => {
    const raw = ["---", "name: Interview", "confidential: true", "---", "Body"].join("\r\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.frontmatter.managed).toEqual({ name: "Interview", confidential: true });
  });

  it("allows an explicit empty value for name/model", () => {
    const raw = ["---", "name: ", "model:", "---", "Body"].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.frontmatter.managed).toEqual({ name: "", model: "" });
  });
});

describe("serializeFrontmatter", () => {
  it("writes managed keys in a fixed order, then unknown lines, then the body", () => {
    const out = serializeFrontmatter({
      managed: { icon: "users", model: "gpt-5", name: "Interview", confidential: true },
      unknownLines: ["tags: work"],
      body: "Body text.",
    });
    expect(out).toBe(
      [
        "---",
        "name: Interview",
        "confidential: true",
        "model: gpt-5",
        "icon: users",
        "tags: work",
        "---",
        "Body text.",
      ].join("\n"),
    );
  });

  it("omits a managed key entirely when it is undefined", () => {
    const out = serializeFrontmatter({ managed: { name: "Meeting" }, body: "" });
    expect(out).toBe(["---", "name: Meeting", "---", ""].join("\n"));
  });

  it("always emits a frontmatter block even with nothing managed and no unknown lines", () => {
    const out = serializeFrontmatter({ managed: {}, body: "Body" });
    expect(out).toBe(["---", "---", "Body"].join("\n"));
  });
});

describe("parseFrontmatter + serializeFrontmatter round-trip", () => {
  it("preserves every managed value and every unknown line through a read-then-write with no changes", () => {
    const raw = [
      "---",
      "name: Interview",
      "confidential: true",
      "custom-key: some hand-written value",
      "model: gpt-5",
      "---",
      "",
      "# Instructions",
      "Body content across multiple lines.",
      "",
    ].join("\n");

    const parsed = parseFrontmatter(raw);
    const written = serializeFrontmatter({
      managed: parsed.frontmatter.managed,
      unknownLines: parsed.frontmatter.unknownLines,
      body: parsed.body,
    });
    const reparsed = parseFrontmatter(written);

    expect(reparsed.frontmatter.managed).toEqual(parsed.frontmatter.managed);
    expect(reparsed.frontmatter.unknownLines).toEqual(parsed.frontmatter.unknownLines);
    expect(reparsed.body).toBe(parsed.body);
  });

  it("a name change does not disturb an unrelated unknown key", () => {
    const raw = ["---", "name: Interview", "custom: keep-me", "---", "Body"].join("\n");
    const parsed = parseFrontmatter(raw);
    const written = serializeFrontmatter({
      managed: { ...parsed.frontmatter.managed, name: "Interview (renamed)" },
      unknownLines: parsed.frontmatter.unknownLines,
      body: parsed.body,
    });
    const reparsed = parseFrontmatter(written);
    expect(reparsed.frontmatter.managed.name).toBe("Interview (renamed)");
    expect(reparsed.frontmatter.unknownLines).toEqual(["custom: keep-me"]);
  });
});

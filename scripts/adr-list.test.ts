import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { filterAdrs, listAdrs, parseAdr } from "./adr-list";

describe("adr-list", () => {
  test("reads a bulleted Status line and its continuation", () => {
    const text = [
      "# ADR 0047 — Overlay windows drop the OS glass material",
      "",
      "- **Status:** accepted; implemented.",
      "  Amended by ADR-0065.",
      "- **Date:** 2026-10-16",
    ].join("\n");
    expect(parseAdr("0047-overlay.md", text)).toEqual({
      number: "0047",
      title: "Overlay windows drop the OS glass material",
      status: "accepted; implemented. Amended by ADR-0065.",
    });
  });

  test("reads an unbulleted Status line and a hyphenated heading", () => {
    const text = [
      "# ADR-0013 — Structured local logging",
      "",
      "**Date:** 2026-09-12",
      "**Status:** accepted; block A implemented",
      "**not implemented** as of 2026-10-16",
      "",
      "## Context",
    ].join("\n");
    const entry = parseAdr("0013-logging.md", text);
    expect(entry.title).toBe("Structured local logging");
    expect(entry.status).toBe("accepted; block A implemented **not implemented** as of 2026-10-16");
  });

  test("says so when an ADR has no Status line", () => {
    expect(parseAdr("0099-x.md", "# ADR 0099 — X\n").status).toBe("(no Status line)");
  });

  test("filters on title or status, ignoring case", () => {
    const entries = [
      { number: "0001", title: "Desktop app", status: "accepted" },
      { number: "0002", title: "Clean room", status: "Amended by 0005" },
    ];
    expect(filterAdrs(entries, "amended").map((e) => e.number)).toEqual(["0002"]);
    expect(filterAdrs(entries, undefined)).toHaveLength(2);
  });

  test("every ADR in the repository has a Status line", () => {
    const missing = listAdrs(resolve(import.meta.dir, "..", "docs", "adr")).filter(
      (entry) => entry.status === "(no Status line)",
    );
    expect(missing).toEqual([]);
  });
});

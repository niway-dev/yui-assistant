import { describe, expect, it } from "bun:test";
import { findImportantCursors } from "./check-no-cursor-important";

describe("findImportantCursors (ADR-0080)", () => {
  it("flags an important cursor in CSS, with its line", () => {
    const css = ".a {\n  color: red;\n}\n.b {\n  cursor: pointer !important;\n}\n";
    expect(findImportantCursors("x.css", css)).toEqual(["x.css:5: cursor: pointer !important"]);
  });

  it("flags a cursor set important through the style API", () => {
    const ts = `el.style.setProperty("cursor", "grab", "important");\n`;
    expect(findImportantCursors("x.ts", ts)).toHaveLength(1);
  });

  it("flags an important cursor in a React style object, cssText or a style attribute string", () => {
    for (const source of [
      `<div style={{ cursor: "pointer !important" }} />`,
      `<div style={{cursor:'grab !important'}} />`,
      `el.style.cssText = "cursor: pointer !important; color: red";`,
      `el.setAttribute("style", "cursor: text !important");`,
    ]) {
      expect(findImportantCursors("x.tsx", source)).toHaveLength(1);
    }
  });

  it("lets plain cursor declarations through: they are the visible-mode affordances", () => {
    const css = ".a {\n  cursor: pointer;\n}\n.b {\n  cursor: grab;\n  color: red !important;\n}\n";
    expect(findImportantCursors("x.css", css)).toEqual([]);
  });
});

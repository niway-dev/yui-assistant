import { describe, expect, test } from "bun:test";
import { findNativeTitles } from "./check-no-native-title";

describe("check-no-native-title", () => {
  test("flags title on a DOM element, multi-line and self-closing", () => {
    const src = `const a = <button\n  type="button"\n  title={x}\n/>;\nconst b = <span title="y">z</span>;`;
    expect(findNativeTitles("f.tsx", src)).toHaveLength(2);
  });

  test("flags an SVG <title> element, which is the same native tooltip", () => {
    const src = `const a = <svg><title>Pause</title><path d="M0 0" /></svg>;`;
    expect(findNativeTitles("f.tsx", src)).toEqual(["f.tsx:1: <title> element (SVG tooltip)"]);
  });

  test("allows title as a component prop", () => {
    expect(findNativeTitles("f.tsx", `const a = <Card title="x"><h2>x</h2></Card>;`)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { defaultAnswerPreferences, type AnswerPreferences } from "../preferences";
import {
  ENTITLEMENT_UNRESTRICTED,
  allowedChoices,
  effortFor,
  isSelectionAllowed,
  parseTierOverrides,
  resolveEffectiveSelection,
} from "../tree";

const LOCAL_MODEL = "local-model.gguf";
const localPrefs = defaultAnswerPreferences(LOCAL_MODEL);
const geminiPrefs: AnswerPreferences = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: "gemini-3.8-flash",
  localModelId: LOCAL_MODEL,
};
const cloudPrefs: AnswerPreferences = {
  version: 1,
  tier: "CLOUD",
  vendor: "YUI",
  modelId: "yui-1",
  localModelId: LOCAL_MODEL,
};
const effortModel = { options: [{ id: "effort", choices: ["low", "medium", "high"] }] } as const;

describe("allowedChoices", () => {
  it("lists CLOUD, LOCAL, BYOK in that order with the registry statuses", () => {
    const tree = allowedChoices(localPrefs, ENTITLEMENT_UNRESTRICTED);
    expect(tree.tiers.map((t) => [t.id, t.status, t.decidedBy])).toEqual([
      ["CLOUD", "coming-soon", "ADR-0069"],
      ["LOCAL", "available", "ADR-0069"],
      ["BYOK", "available", "ADR-0069"],
    ]);
    const byok = tree.tiers[2]!;
    expect(byok.vendors.map((v) => v.id)).toEqual(["GEMINI", "OPENAI", "ANTHROPIC"]);
    const gemini = byok.vendors[0]!;
    expect(gemini.models).toEqual([
      expect.objectContaining({ id: "gemini-3.8-flash", status: "available", source: "catalog" }),
    ]);
    expect(tree.tiers[1]!.vendors[0]!.models).toBe("catalog");
  });

  it("a stored BYOK/GEMINI choice is both selected and effective", () => {
    const tree = allowedChoices(geminiPrefs, ENTITLEMENT_UNRESTRICTED, undefined, {
      defaultLocalModelId: LOCAL_MODEL,
    });
    const expected = { tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" };
    expect(tree.selected).toEqual(expected);
    expect(tree.effective).toEqual(expected);
  });

  it("a stored CLOUD/YUI choice stays selected but resolves effective to LOCAL with the default model", () => {
    const tree = allowedChoices(cloudPrefs, ENTITLEMENT_UNRESTRICTED, undefined, {
      defaultLocalModelId: LOCAL_MODEL,
    });
    expect(tree.selected).toEqual({ tier: "CLOUD", vendor: "YUI", modelId: "yui-1" });
    expect(tree.effective).toEqual({ tier: "LOCAL", vendor: "LLAMA_CPP", modelId: LOCAL_MODEL });
  });

  it("a LOCAL selection keeps its own model id", () => {
    const prefs = defaultAnswerPreferences("other.gguf");
    const tree = allowedChoices(prefs, ENTITLEMENT_UNRESTRICTED);
    expect(tree.effective.modelId).toBe("other.gguf");
  });

  it("the LOCAL fallback uses the stored localModelId, and the default only when it is empty", () => {
    const stored = { ...cloudPrefs, localModelId: "stored.gguf" };
    const tree = allowedChoices(stored, ENTITLEMENT_UNRESTRICTED, undefined, {
      defaultLocalModelId: "catalog-default.gguf",
    });
    expect(tree.effective).toEqual({ tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "stored.gguf" });
    const empty = { ...cloudPrefs, localModelId: "" };
    expect(
      allowedChoices(empty, ENTITLEMENT_UNRESTRICTED, undefined, {
        defaultLocalModelId: "catalog-default.gguf",
      }).effective.modelId,
    ).toBe("catalog-default.gguf");
  });

  it("a dev override on a tier marks it dev-override and changes its status", () => {
    const tree = allowedChoices(cloudPrefs, ENTITLEMENT_UNRESTRICTED, { CLOUD: "available" });
    expect(tree.tiers[0]).toEqual(
      expect.objectContaining({ id: "CLOUD", status: "available", decidedBy: "dev-override" }),
    );
  });

  it("a disabled tier is absent-from-selectable and a selection on it is not allowed", () => {
    const tree = allowedChoices(geminiPrefs, ENTITLEMENT_UNRESTRICTED, { BYOK: "disabled" });
    expect(tree.tiers.find((t) => t.id === "BYOK")!.status).toBe("disabled");
    expect(isSelectionAllowed(tree, geminiPrefs)).toBe(false);
    expect(resolveEffectiveSelection(geminiPrefs, tree, LOCAL_MODEL)).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: LOCAL_MODEL,
    });
  });

  it("isSelectionAllowed rejects unknown models and wrong vendor-tier pairs", () => {
    const tree = allowedChoices(localPrefs, ENTITLEMENT_UNRESTRICTED);
    expect(isSelectionAllowed(tree, { ...geminiPrefs, modelId: "nope" })).toBe(false);
    expect(isSelectionAllowed(tree, { tier: "LOCAL", vendor: "GEMINI", modelId: "x" })).toBe(false);
    expect(isSelectionAllowed(tree, { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "" })).toBe(
      false,
    );
    expect(isSelectionAllowed(tree, geminiPrefs)).toBe(true);
  });
});

describe("parseTierOverrides", () => {
  it("accepts cloud:available and skips malformed entries", () => {
    expect(parseTierOverrides("cloud:nonsense,,byok")).toEqual({});
    expect(parseTierOverrides(undefined)).toEqual({});
    expect(parseTierOverrides("")).toEqual({});
    expect(parseTierOverrides("cloud:available,byok:disabled")).toEqual({
      CLOUD: "available",
      BYOK: "disabled",
    });
    expect(parseTierOverrides(" Cloud : available , bogus:disabled")).toEqual({
      CLOUD: "available",
    });
  });
});

describe("effortFor", () => {
  it("returns the request-kind default, honours a listed override, ignores an unlisted one, and is undefined for a model without the option", () => {
    expect(effortFor(geminiPrefs, "shortAnswer", effortModel)).toBe("low");
    expect(effortFor(geminiPrefs, "explanation", effortModel)).toBe("high");
    expect(effortFor(geminiPrefs, "recap", effortModel)).toBe("medium");
    const withOverride: AnswerPreferences = {
      ...geminiPrefs,
      options: { shortAnswer: { effort: "high" } },
    };
    expect(effortFor(withOverride, "shortAnswer", effortModel)).toBe("high");
    const narrow = { options: [{ id: "effort", choices: ["low", "medium"] }] } as const;
    expect(effortFor(withOverride, "shortAnswer", narrow)).toBe("low");
    expect(effortFor(withOverride, "explanation", narrow)).toBe("low");
    expect(effortFor(withOverride, "shortAnswer", { options: [] })).toBeUndefined();
    expect(effortFor(withOverride, "shortAnswer", null)).toBeUndefined();
  });
});

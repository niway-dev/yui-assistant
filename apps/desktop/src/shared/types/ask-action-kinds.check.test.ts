import { describe, expect, it } from "vitest";
import type { AskActionKind } from "@invisible-assistant/overlay-core/session-context";
import { ASK_ACTION_KINDS } from "@invisible-assistant/overlay-core/session-context";
import { ASK_ACTIONS, type AskAction } from "./ask";

/**
 * `ASK_ACTIONS` (this app) and `ASK_ACTION_KINDS` (the pure package, which
 * cannot import from this app) are hand-mirrored unions — see both
 * declarations' own doc comments. These two lines exist only to fail to
 * COMPILE if either union gains or loses a member without the other: a
 * member missing from one side makes that assignment a type error, catching
 * the drift before `isValidSessionEvent` would silently reject the new
 * durable events at read time.
 */
const _checkActionAssignableToKind: AskActionKind[] = [...ASK_ACTIONS];
const _checkKindAssignableToAction: AskAction[] = [...ASK_ACTION_KINDS];

describe("ASK_ACTIONS / ASK_ACTION_KINDS parity", () => {
  it("keeps the same members (the type-level check above is the real guard)", () => {
    expect([...ASK_ACTIONS].sort()).toEqual([...ASK_ACTION_KINDS].sort());
    expect(_checkActionAssignableToKind.length).toBe(ASK_ACTIONS.length);
    expect(_checkKindAssignableToAction.length).toBe(ASK_ACTION_KINDS.length);
  });
});

import { describe, expect, it } from "vitest";
import type { AppSettings } from "@shared/types";
import { installFakeApi } from "./fake-api";

/**
 * I2 (`final-review.md`): the
 * recorded mutation for Task 5's fix (`SETTINGS_PATCH_FIELDS` shared between
 * `settings.ipc.ts` and this fake) proved the allow-list is a single shared
 * list, not two independently maintained ones — it did not prove the fake
 * actually *consults* that list on every `settings.update` call. A fake more
 * permissive than production is the exact defect that cost this branch a
 * whole fix round (task-5-review.md's C1/C2), and no amount of care writing
 * a test *against* the fake could have caught it, since every such test
 * necessarily only exercises fields the fake already accepts.
 *
 * `shortcuts` is `AppSettings`'s own example of a field deliberately absent
 * from `SETTINGS_PATCH_FIELDS` (see that constant's doc comment) — it goes
 * through its own dedicated `shortcuts:*` IPC surface, never
 * `settings:update`. Patching it through the fake and asserting it is
 * dropped is therefore a direct test of "does the fake filter by the same
 * list", not merely "is the list defined once".
 */
describe("installFakeApi — settings.update", () => {
  it("drops a field absent from SETTINGS_PATCH_FIELDS, the same allow-list the real settings:update handler enforces", async () => {
    const state = installFakeApi({});
    const before = state.settings.shortcuts;

    const result = await window.api.settings.update({
      shortcuts: "not-a-real-shortcuts-object",
    } as unknown as Partial<AppSettings>);

    expect(result.shortcuts).toBe(before);
    expect(state.settings.shortcuts).toBe(before);
  });
});

/**
 * ADR-0007's own verification procedure (`docs/adr/0007-prompt-caching-verify-dont-assume.md`),
 * made runnable rather than left as prose. This test cannot run in the
 * environment this phase was built in — there is no `GEMINI_API_KEY` here,
 * and this phase's own instructions explicitly forbid attempting a real
 * network call regardless. `describe.skipIf` gates the whole block on the
 * key's presence, so **this file is entirely skipped, not attempted, in
 * this build's CI/test runs** — `bun run verify`/`bun run test` show it as
 * skipped, never failing, never silently calling the network.
 *
 * **How a human runs this once a real key exists — one command:**
 *
 * ```
 * GEMINI_API_KEY=... bun run test:prompt-caching
 * ```
 *
 * (from `apps/desktop`; the root-level equivalent works too since Turbo
 * forwards the filter). It follows ADR-0007's exact procedure:
 *
 * 1. Assemble a real stable prefix whose length exceeds Gemini's documented
 *    implicit-caching minimum (~1,024 tokens at ADR-0007's writing —
 *    `verifyThresholdIsCurrent` below is where a human re-checks that figure
 *    against Google's own docs before trusting this test's threshold).
 * 2. Make two calls with the *same* stable prefix and *different* volatile
 *    suffixes, for each of the two placements ADR-0007 names: the prefix as
 *    `systemInstruction` (the payload contract's own default placement,
 *    `payload.ts`), and the prefix folded into the first `user` message
 *    (ADR-0007's documented fallback if the first placement never caches).
 * 3. Read `cachedContentTokenCount` off the *second* call's `usageMetadata`
 *    in each pair (the first call has nothing to have cached yet) and print
 *    both results plainly, so a human can copy them straight into
 *    `docs/progress.md` and this ADR's own status line — this test
 *    deliberately does not assert a pass/fail on the cached count itself,
 *    since the whole point of ADR-0007 is that the answer is not assumed in
 *    either direction; only that both real calls succeeded and returned
 *    real usage metadata to read.
 */

import { GoogleGenAI } from "@google/genai";
import { describe, expect, it } from "vitest";

const apiKey = process.env["GEMINI_API_KEY"];

/**
 * Filler text repeated until the block is comfortably over the documented
 * threshold — content is irrelevant to caching, only stability (byte-identical
 * across both calls in a pair) and length matter.
 */
function buildStablePrefixOverCachingThreshold(): string {
  const sentence =
    "This sentence exists only to occupy tokens for the ADR-0007 prompt-caching verification test. ";
  // ~20 tokens/sentence at a rough 4-chars-per-token estimate; 100 repeats
  // comfortably clears the ~1,024-token implicit-caching minimum documented
  // at ADR-0007's writing. Re-derive this multiplier if that figure has
  // since changed — see the module doc's point 1.
  return sentence.repeat(100);
}

describe.skipIf(!apiKey)(
  "ADR-0007 — prompt caching verification (requires a real GEMINI_API_KEY; never runs in this build's own environment)",
  () => {
    const model = "gemini-2.5-flash";
    const stablePrefix = buildStablePrefixOverCachingThreshold();

    it("systemInstruction placement: two calls, same stable prefix, cachedContentTokenCount read from the second", async () => {
      const client = new GoogleGenAI({ apiKey: apiKey as string });

      const first = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: "What is 2 + 2?" }] }],
        config: { systemInstruction: stablePrefix },
      });
      const second = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: "What is 3 + 3?" }] }],
        config: { systemInstruction: stablePrefix },
      });

      // This IS the deliverable: a human reads this output and records it in docs/progress.md and ADR-0007.
      console.log(
        "[ADR-0007] systemInstruction placement — first call usageMetadata:",
        first.usageMetadata,
      );
      console.log(
        "[ADR-0007] systemInstruction placement — second call usageMetadata:",
        second.usageMetadata,
      );
      console.log(
        `[ADR-0007] systemInstruction placement — cachedContentTokenCount: ${second.usageMetadata?.cachedContentTokenCount ?? 0}`,
      );

      expect(second.usageMetadata).toBeDefined();
    });

    it("first-user-message placement (ADR-0007's documented fallback): two calls, cachedContentTokenCount read from the second", async () => {
      const client = new GoogleGenAI({ apiKey: apiKey as string });

      const first = await client.models.generateContent({
        model,
        contents: [
          { role: "user", parts: [{ text: `${stablePrefix}\n\nQuestion: What is 2 + 2?` }] },
        ],
      });
      const second = await client.models.generateContent({
        model,
        contents: [
          { role: "user", parts: [{ text: `${stablePrefix}\n\nQuestion: What is 3 + 3?` }] },
        ],
      });

      console.log(
        "[ADR-0007] first-user-message placement — first call usageMetadata:",
        first.usageMetadata,
      );
      console.log(
        "[ADR-0007] first-user-message placement — second call usageMetadata:",
        second.usageMetadata,
      );
      console.log(
        `[ADR-0007] first-user-message placement — cachedContentTokenCount: ${second.usageMetadata?.cachedContentTokenCount ?? 0}`,
      );

      expect(second.usageMetadata).toBeDefined();
    });
  },
);

import { describe, expect, it } from "vitest";
import { scrubApiKeys } from "./api-key-scrub";

describe("scrubApiKeys", () => {
  it("replaces Google, OpenAI and Anthropic keys, whole, and leaves the rest of the text", () => {
    expect(
      scrubApiKeys(
        "401 Incorrect API key provided: sk-proj-AbC_dEf-123456789xyzXYZ-0987654321_abcd. " +
          "Also AIzaSyB1_this-looks-like-a-real-google-key-xyz and sk-ant-api03-AbC_dEf-123456789xyz.",
      ),
    ).toBe("401 Incorrect API key provided: [redacted]. Also [redacted] and [redacted].");
  });

  it("leaves a short sk- prefix alone: a masked fragment such as sk-...abcd carries no key", () => {
    expect(scrubApiKeys("key sk-...abcd was rejected")).toBe("key sk-...abcd was rejected");
  });
});

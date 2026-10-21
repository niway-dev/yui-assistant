import type * as SharedTypes from "@shared/types";

/**
 * Cloud answers are "Coming soon" (ADR-0068): `CLOUD_ANSWERS_AVAILABLE` is
 * `false`, so Cloud and Own key cannot be chosen anywhere. Their screens stay
 * in the code for the day the hosted model ships, and so does their coverage:
 * a test file mocks `@shared/types` through {@link withCloudAnswersSwitch}, and
 * a test that calls {@link shipCloudAnswers} runs as if cloud answers had
 * shipped. Every other test sees the build as it is.
 *
 * ```ts
 * vi.mock("@shared/types", async (importOriginal) =>
 *   (await import("@renderer/test/cloud-answers")).withCloudAnswersSwitch(
 *     await importOriginal(),
 *   ),
 * );
 * afterEach(resetCloudAnswers);
 * ```
 */
const cloudAnswers = { available: false };

export function shipCloudAnswers(): void {
  cloudAnswers.available = true;
}

export function resetCloudAnswers(): void {
  cloudAnswers.available = false;
}

export function withCloudAnswersSwitch(actual: typeof SharedTypes): typeof SharedTypes {
  return {
    ...actual,
    get CLOUD_ANSWERS_AVAILABLE() {
      return cloudAnswers.available;
    },
    isAvailableReasoningMode: (value: unknown): value is SharedTypes.ReasoningMode =>
      cloudAnswers.available
        ? actual.isReasoningMode(value)
        : actual.isAvailableReasoningMode(value),
  };
}

/** Hallucination-filter accuracy benchmark against the hand-authored junk/real-string fixtures (D25). */

import { filterHallucination } from "../src/transcript-filter";
import { HALLUCINATION_FIXTURES } from "../src/testing/text-fixtures";

export interface HallucinationBenchCase {
  label: string;
  expectedKeep: boolean;
  actualKeep: boolean;
  correct: boolean;
  reason?: string;
}

export interface HallucinationBenchResult {
  cases: HallucinationBenchCase[];
  accuracy: number;
}

export function runHallucinationBench(): HallucinationBenchResult {
  const cases = HALLUCINATION_FIXTURES.map((fixture) => {
    const result = filterHallucination({
      text: fixture.text,
      meanTokenLogProb: fixture.meanTokenLogProb,
    });
    return {
      label: fixture.label,
      expectedKeep: fixture.expectedKeep,
      actualKeep: result.keep,
      correct: result.keep === fixture.expectedKeep,
      reason: result.reason,
    };
  });

  const accuracy = cases.filter((c) => c.correct).length / cases.length;
  return { cases, accuracy };
}
